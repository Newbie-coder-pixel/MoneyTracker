import { addDays, todayKey } from '../lib/dates'
import { isPerson } from '../lib/people'
import { catchUp, isBehind, tooManyMissed, transactionFromTemplate } from '../lib/recurring'
import { serial } from '../lib/serial'
import { scheduleProblem, ValidationError } from '../lib/validation'
import { checkBudgets } from './budgets'
import { newId } from './ids'
import { db } from './schema'
import type { DateKey, Recurring, Transaction, Wallet } from './types'
import { walletBlocker } from './wallets'

/** How many dates are recorded in one transaction. Between two of them the screens can read. */
const STEP = 500

/** The transactions that say what is still owed, for the people of the transfers that have days to catch up with. */
async function transactionsWithPeople(recurring: Recurring[], wallets: Wallet[], today: DateKey): Promise<Transaction[]> {
  const people = new Set(wallets.filter(isPerson).map((w) => w.id))
  const transfers = recurring.filter((r) => r.template.type === 'transfer' && isBehind(r, today))
  const ids = transfers.flatMap(({ template: { walletId, toWalletId = '' } }) => [walletId, toWalletId]).filter((id) => people.has(id))
  return ids.length ? db.transactions.where('walletId').anyOf(ids).or('toWalletId').anyOf(ids).toArray() : []
}

/**
 * Catch-up on app open and on every new day (FR-7.4): records every date since the last run
 * (`catchUp`), in steps so that a long backlog doesn't hold up the app. Each step is one
 * transaction that says how far it got: two tabs take turns, and a run that fails leaves nothing
 * half done and goes on from there the next time. More dates than `MAX_MISSED` are left alone. Each
 * step looks at that again, because a restore or a new schedule may have come in between.
 */
export const processRecurring = serial(async (today: DateKey = todayKey()): Promise<{ created: number; pending: number }> => {
  const done = { created: 0, pending: 0 }
  // Every start of the app comes here, mostly with nothing left to do: don't read the whole history for that.
  if (!(await db.recurring.toArray()).some((r) => isBehind(r, today))) return done
  for (let finished = false; !finished; ) {
    const step = await db.transaction('rw', db.recurring, db.recurringOccurrences, db.transactions, db.wallets, async () => {
      const recurring = await db.recurring.toArray()
      if (tooManyMissed(recurring, today)) return null
      const [recurringOccurrences, wallets] = await Promise.all([db.recurringOccurrences.toArray(), db.wallets.toArray()])
      const transactions = await transactionsWithPeople(recurring, wallets, today)
      const missed = catchUp({ recurring, recurringOccurrences, wallets, transactions }, today, newId, Date.now(), STEP)
      await db.transactions.bulkAdd(missed.transactions)
      await db.recurringOccurrences.bulkAdd(missed.occurrences)
      await db.recurring.bulkPut(missed.schedules)
      return missed
    })
    if (!step) break
    finished = step.finished
    done.created += step.transactions.length
    done.pending += step.occurrences.length - step.transactions.length
    if (step.transactions.length) await checkBudgets(step.transactions.map((tx) => tx.date))
  }
  return done
})

/**
 * The same after a change to the schedules: one may be due today, and without a wrong one the others
 * can go on (`tooManyMissed`). The change is stored by then, so a failure is only logged, and the
 * next daily run goes on from there.
 */
export async function recordMissed(): ReturnType<typeof processRecurring> {
  try {
    return await processRecurring()
  } catch (e) {
    console.error('Recording the missed dates failed', e)
    return { created: 0, pending: 0 }
  }
}

export interface ConfirmChanges {
  /** "Ubah nominal": for this occurrence only. */
  amount?: number
  /** Replacements for an archived wallet; the schedule moves to them too. */
  walletId?: string
  toWalletId?: string
}

/**
 * "Catat" on a pending occurrence (FR-7.3). When the schedule points to an archived wallet,
 * on either side of a transfer, it rejects with a ValidationError until a replacement is
 * given; the schedule keeps that one, so its next occurrences don't ask again.
 */
export async function confirmOccurrence(occurrenceId: string, { amount, walletId, toWalletId }: ConfirmChanges = {}): Promise<void> {
  let date: DateKey | undefined
  await db.transaction('rw', db.recurringOccurrences, db.recurring, db.transactions, db.wallets, async () => {
    const occ = await db.recurringOccurrences.get(occurrenceId)
    if (!occ || occ.status !== 'pending') return
    const r = await db.recurring.get(occ.recurringId)
    if (!r) return
    const template = { ...r.template, ...(walletId && { walletId }), ...(toWalletId && { toWalletId }) }
    const blocker = await walletBlocker(template)
    if (blocker) throw new ValidationError(blocker)
    if (walletId || toWalletId) await db.recurring.update(r.id, { template })
    const now = Date.now()
    const tx = transactionFromTemplate({ ...r, template }, occ.date, amount ?? template.amount, newId(), now)
    await db.transactions.add(tx)
    await db.recurringOccurrences.update(occ.id, { status: 'done', transactionId: tx.id, amountOverride: amount, updatedAt: now })
    date = occ.date
  })
  if (date) await checkBudgets([date])
}

/** "Lewati" (FR-7.3). */
export async function skipOccurrence(occurrenceId: string): Promise<void> {
  await db.recurringOccurrences.update(occurrenceId, { status: 'skipped', updatedAt: Date.now() })
}

/**
 * "Sudah dibayar" on a date that isn't recorded yet (FR-4.5): the schedule skips it, because the user has
 * paid and recorded it by hand. It records no transaction. Gives the id for `unmarkPaid`, or nothing
 * when that date was recorded, skipped or marked in the meantime. `isPaidByHand` knows it by its times.
 */
export async function markPaid(recurringId: string, date: DateKey): Promise<string | undefined> {
  return db.transaction('rw', db.recurringOccurrences, async () => {
    if (await db.recurringOccurrences.where('[recurringId+date]').equals([recurringId, date]).count()) return undefined
    const now = Date.now()
    return db.recurringOccurrences.add({ id: newId(), recurringId, date, status: 'skipped', createdAt: now, updatedAt: now })
  })
}

/** "Urungkan" and "Batalkan": nothing is left of it, so the schedule records the date when it comes, and today's at once. */
export async function unmarkPaid(occurrenceId: string): Promise<void> {
  const today = todayKey()
  await db.transaction('rw', db.recurringOccurrences, db.recurring, async () => {
    const skipped = await db.recurringOccurrences.get(occurrenceId)
    if (!skipped) return
    await db.recurringOccurrences.delete(occurrenceId)
    // Once its day has come, the daily run has passed it: that looks at it again.
    const schedule = await db.recurring.get(skipped.recurringId)
    if (skipped.date <= today && schedule?.lastProcessedDate === today) await db.recurring.update(schedule.id, { lastProcessedDate: addDays(skipped.date, -1) })
  })
  await recordMissed()
}

export type RecurringDraft = Omit<Recurring, 'id' | 'createdAt' | 'lastProcessedDate' | 'paused'>

/**
 * Creating starts processing from startDate. Editing only affects future
 * occurrences; recorded transactions stay as they were (FR-7.8). An impossible
 * schedule or an archived wallet is rejected with a ValidationError.
 */
export async function saveRecurring(draft: RecurringDraft, existingId?: string): Promise<string> {
  const problem = scheduleProblem(draft) ?? (await walletBlocker(draft.template))
  if (problem) throw new ValidationError(problem)
  if (existingId) {
    await db.recurring.update(existingId, { ...draft })
    return existingId
  }
  const id = newId()
  await db.recurring.add({ ...draft, id, paused: false, createdAt: Date.now() })
  return id
}

export async function setRecurringPaused(id: string, paused: boolean): Promise<void> {
  // Resuming continues from today: dates during the pause aren't created, today's still is.
  await db.recurring.update(id, paused ? { paused } : { paused, lastProcessedDate: addDays(todayKey(), -1) })
}

/** Deletes the schedule and its pending occurrences; recorded transactions stay. */
export async function deleteRecurring(id: string): Promise<void> {
  await db.transaction('rw', db.recurring, db.recurringOccurrences, async () => {
    await db.recurringOccurrences.where('recurringId').equals(id).filter((o) => o.status === 'pending').delete()
    await db.recurring.delete(id)
  })
}
