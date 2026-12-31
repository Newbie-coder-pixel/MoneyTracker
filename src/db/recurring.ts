import { addDays, todayKey } from '../lib/dates'
import { catchUp, isBehind, transactionFromTemplate } from '../lib/recurring'
import { serial } from '../lib/serial'
import { scheduleProblem, ValidationError } from '../lib/validation'
import { checkBudgets } from './budgets'
import { newId } from './ids'
import { db } from './schema'
import type { DateKey, Recurring } from './types'
import { walletBlocker } from './wallets'

/**
 * Catch-up on app open and on every new day (FR-7.4): records every date since the last run
 * (`catchUp`). All in one transaction: two tabs take turns, a restore can't come in between, and
 * a run that fails leaves nothing half done.
 */
export const processRecurring = serial(async (today: DateKey = todayKey()): Promise<{ created: number; pending: number }> => {
  // Every start of the app comes here, mostly with nothing left to do: don't read the whole history for that.
  if (!(await db.recurring.toArray()).some((r) => isBehind(r, today))) return { created: 0, pending: 0 }
  const { transactions, occurrences } = await db.transaction('rw', db.recurring, db.recurringOccurrences, db.transactions, db.wallets, async () => {
    const [recurring, recurringOccurrences, wallets] = await Promise.all([db.recurring.toArray(), db.recurringOccurrences.toArray(), db.wallets.toArray()])
    const missed = catchUp({ recurring, recurringOccurrences, wallets }, today, newId)
    await db.transactions.bulkAdd(missed.transactions)
    await db.recurringOccurrences.bulkAdd(missed.occurrences)
    await db.recurring.bulkPut(missed.schedules)
    return missed
  })
  if (transactions.length) await checkBudgets(transactions.map((tx) => tx.date))
  return { created: transactions.length, pending: occurrences.length - transactions.length }
})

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
