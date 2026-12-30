import Dexie from 'dexie'
import { addDays, todayKey } from '../lib/dates'
import { dueDates } from '../lib/recurring'
import { serial } from '../lib/serial'
import { ValidationError } from '../lib/validation'
import { checkBudgets } from './budgets'
import { newId } from './ids'
import { db } from './schema'
import type { DateKey, Recurring, RecurringOccurrence, Transaction } from './types'
import { walletBlocker } from './wallets'

/** Generated transactions get a fixed early time so they sort below what the user logs that day. */
const GENERATED_TIME = '00:00'

function transactionFromTemplate(r: Recurring, date: DateKey, amount: number, now: number): Transaction {
  const t = r.template
  return {
    id: newId(),
    type: t.type,
    amount,
    categoryId: t.type === 'transfer' ? undefined : t.categoryId,
    walletId: t.walletId,
    toWalletId: t.type === 'transfer' ? t.toWalletId : undefined,
    date,
    time: GENERATED_TIME,
    note: t.note || r.name,
    recurringId: r.id,
    occurrenceDate: date,
    createdAt: now,
    updatedAt: now,
  }
}

/**
 * Catch-up on app open and on every new day (FR-7.4): creates every occurrence since the
 * last run. Runs one at a time in this tab, and the unique [recurringId+date] index makes it
 * safe to run twice (two tabs): any existing occurrence — pending, done or skipped — is left
 * alone. Nothing is recorded in an archived wallet: those wait for another wallet, also in
 * "Otomatis" mode.
 */
export const processRecurring = serial(async (today: DateKey = todayKey()): Promise<{ created: number; pending: number }> => {
  const schedules = await db.recurring.toArray()
  const touchedDates: DateKey[] = []
  let created = 0
  let pending = 0

  for (const r of schedules) {
    // Paused schedules skip the dates they were paused for instead of catching up later (FR-7.6).
    const dates = r.paused ? [] : dueDates(r, today)
    for (const date of dates) {
      try {
        await db.transaction('rw', db.recurringOccurrences, db.transactions, db.wallets, async () => {
          const exists = await db.recurringOccurrences.where('[recurringId+date]').equals([r.id, date]).count()
          if (exists) return
          const now = Date.now()
          const occurrence: RecurringOccurrence = { id: newId(), recurringId: r.id, date, status: 'pending', createdAt: now, updatedAt: now }
          if (r.mode === 'auto' && !(await walletBlocker(r.template))) {
            const tx = transactionFromTemplate(r, date, r.template.amount, now)
            await db.transactions.add(tx)
            occurrence.status = 'done'
            occurrence.transactionId = tx.id
            touchedDates.push(date)
            created++
          } else {
            pending++
          }
          await db.recurringOccurrences.add(occurrence)
        })
      } catch (e) {
        // Another tab won the race for this occurrence.
        if (!(e instanceof Dexie.ConstraintError)) throw e
      }
    }
    if (!r.lastProcessedDate || r.lastProcessedDate < today) {
      await db.recurring.update(r.id, { lastProcessedDate: today })
    }
  }

  if (touchedDates.length) await checkBudgets(touchedDates)
  return { created, pending }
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
    const tx = transactionFromTemplate({ ...r, template }, occ.date, amount ?? template.amount, now)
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
 * occurrences; recorded transactions stay as they were (FR-7.8). An archived
 * wallet is rejected with a ValidationError.
 */
export async function saveRecurring(draft: RecurringDraft, existingId?: string): Promise<string> {
  const blocker = await walletBlocker(draft.template)
  if (blocker) throw new ValidationError(blocker)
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
