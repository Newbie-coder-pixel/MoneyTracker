import type { DateKey, Recurring, RecurringOccurrence, Transaction, Wallet } from '../db/types'
import { t } from '../i18n'
import { addDays, addMonthsClamped, isoWeekday, maxKey, parseDateKey } from './dates'
import { walletProblem } from './validation'

export type Schedule = Pick<
  Recurring,
  'frequency' | 'interval' | 'dayOfWeek' | 'dayOfMonth' | 'monthOfYear' | 'startDate' | 'endDate' | 'maxCount'
>

/** Guard against runaway loops on corrupted data (daily for ~270 years). */
const MAX_ITERATIONS = 100_000

/** The first occurrence on/after startDate. */
function firstOccurrence(s: Schedule): DateKey {
  const start = parseDateKey(s.startDate)
  switch (s.frequency) {
    case 'daily':
      return s.startDate
    case 'weekly': {
      const target = s.dayOfWeek ?? isoWeekday(s.startDate)
      return addDays(s.startDate, (target - isoWeekday(s.startDate) + 7) % 7)
    }
    case 'monthly': {
      const day = s.dayOfMonth ?? start.day
      const candidate = addMonthsClamped(start.year, start.month, 0, day)
      return candidate >= s.startDate ? candidate : addMonthsClamped(start.year, start.month, 1, day)
    }
    case 'yearly': {
      const month = s.monthOfYear ?? start.month
      const day = s.dayOfMonth ?? start.day
      const candidate = addMonthsClamped(start.year, month, 0, day)
      return candidate >= s.startDate ? candidate : addMonthsClamped(start.year + 1, month, 0, day)
    }
  }
}

/** The n-th occurrence (0-based). Monthly/yearly clamp each time, so the 31st → 30 Sep → 31 Oct. */
function nthOccurrence(s: Schedule, first: DateKey, n: number): DateKey {
  const interval = Math.max(1, s.interval || 1)
  switch (s.frequency) {
    case 'daily':
      return addDays(first, n * interval)
    case 'weekly':
      return addDays(first, n * 7 * interval)
    case 'monthly': {
      const f = parseDateKey(first)
      return addMonthsClamped(f.year, f.month, n * interval, s.dayOfMonth ?? parseDateKey(s.startDate).day)
    }
    case 'yearly': {
      const f = parseDateKey(first)
      return addMonthsClamped(f.year, f.month, n * 12 * interval, s.dayOfMonth ?? parseDateKey(s.startDate).day)
    }
  }
}

/**
 * All occurrence dates in [from, to] (inclusive), honouring startDate, endDate,
 * interval and maxCount (counted from the very first occurrence).
 */
export function occurrencesBetween(s: Schedule, from: DateKey, to: DateKey): DateKey[] {
  const first = firstOccurrence(s)
  const result: DateKey[] = []
  for (let n = 0; n < MAX_ITERATIONS; n++) {
    if (s.maxCount && n >= s.maxCount) break
    const date = nthOccurrence(s, first, n)
    if (date > to || (s.endDate && date > s.endDate)) break
    if (date >= from) result.push(date)
  }
  return result
}

/** Dates the catch-up must handle: since the last processed date (exclusive) up to today (FR-7.4). */
export function dueDates(r: Schedule & Pick<Recurring, 'lastProcessedDate'>, today: DateKey): DateKey[] {
  const from = r.lastProcessedDate ? addDays(r.lastProcessedDate, 1) : r.startDate
  if (from > today) return []
  return occurrencesBetween(r, from, today)
}

/** What makes an occurrence unique: a schedule has at most one per date. */
export const occurrenceKey = (recurringId: string, date: DateKey) => `${recurringId}|${date}`

/** Whether the catch-up still has days to handle for a schedule. */
export const isBehind = (r: Pick<Recurring, 'lastProcessedDate'>, today: DateKey) => !r.lastProcessedDate || r.lastProcessedDate < today

/** Generated transactions get a fixed early time so they sort below what the user logs that day. */
const GENERATED_TIME = '00:00'

export function transactionFromTemplate(r: Recurring, date: DateKey, amount: number, id: string, now: number): Transaction {
  const t = r.template
  return {
    id,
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

/** The rows a catch-up adds, and the schedules it brings up to date. */
export interface CatchUp {
  transactions: Transaction[]
  occurrences: RecurringOccurrence[]
  schedules: Recurring[]
}

/**
 * Everything the schedules still have to do up to today (FR-7.4): one occurrence per missed
 * date, with its transaction in "Otomatis" mode. A date that already has an occurrence
 * (pending, done or skipped) is left alone. Nothing is recorded in an archived wallet: those
 * wait for another wallet, also in "Otomatis" mode. The daily run and the restore preview both
 * use this, so what a preview says is what gets recorded.
 */
export function catchUp(
  data: { recurring: Recurring[]; recurringOccurrences: RecurringOccurrence[]; wallets: Wallet[] },
  today: DateKey,
  newId: () => string,
  now = Date.now(),
): CatchUp {
  const handled = new Set(data.recurringOccurrences.map((o) => occurrenceKey(o.recurringId, o.date)))
  const result: CatchUp = { transactions: [], occurrences: [], schedules: [] }
  for (const r of data.recurring) {
    if (!isBehind(r, today)) continue
    const records = r.mode === 'auto' && !walletProblem(r.template, data.wallets)
    // Paused schedules skip the dates they were paused for instead of catching up later (FR-7.6).
    for (const date of r.paused ? [] : dueDates(r, today)) {
      if (handled.has(occurrenceKey(r.id, date))) continue
      const occurrence: RecurringOccurrence = { id: newId(), recurringId: r.id, date, status: 'pending', createdAt: now, updatedAt: now }
      if (records) {
        const tx = transactionFromTemplate(r, date, r.template.amount, newId(), now)
        result.transactions.push(tx)
        occurrence.status = 'done'
        occurrence.transactionId = tx.id
      }
      result.occurrences.push(occurrence)
    }
    result.schedules.push({ ...r, lastProcessedDate: today })
  }
  return result
}

/** Next occurrence on/after `from`, or null when the schedule has ended. */
export function nextOccurrence(s: Schedule, from: DateKey): DateKey | null {
  // Look ahead just over one full cycle of the longest frequency.
  const horizon = addDays(from, 366 * Math.max(1, s.interval || 1) + 1)
  return occurrencesBetween(s, from, horizon)[0] ?? null
}

/** Whether the schedule will still record something: not paused, and not past its last occurrence. */
export function isActiveSchedule(r: Schedule & Pick<Recurring, 'paused' | 'lastProcessedDate'>): boolean {
  if (r.paused) return false
  const unhandled = r.lastProcessedDate ? addDays(r.lastProcessedDate, 1) : r.startDate
  return nextOccurrence(r, maxKey(unhandled, r.startDate)) !== null
}

/** Rough monthly cost of a schedule, for the "total rutin bulanan" summary. */
export function monthlyEquivalent(s: Pick<Schedule, 'frequency' | 'interval'>, amount: number): number {
  const interval = Math.max(1, s.interval || 1)
  const perMonth = { daily: 365 / 12, weekly: 52 / 12, monthly: 1, yearly: 1 / 12 }[s.frequency]
  return Math.round((amount * perMonth) / interval)
}

/** "Bulanan • Setiap tgl 1", in the current language. */
export function describeSchedule(s: Schedule): string {
  const m = t().recurring
  const every = Math.max(1, s.interval || 1)
  const day = s.dayOfMonth ?? parseDateKey(s.startDate).day
  switch (s.frequency) {
    case 'daily':
      return m.describeDaily(every)
    case 'weekly':
      return m.describeWeekly(every, m.weekdays[(s.dayOfWeek ?? 1) - 1])
    case 'monthly':
      return m.describeMonthly(every, day)
    case 'yearly':
      return m.describeYearly(every, day, m.monthsShort[(s.monthOfYear ?? parseDateKey(s.startDate).month) - 1])
  }
}
