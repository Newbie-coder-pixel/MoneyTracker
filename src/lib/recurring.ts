import type { DateKey, Recurring, RecurringOccurrence, Transaction, Wallet } from '../db/types'
import { t } from '../i18n'
import { computeBalances, debtChanges } from './balance'
import { addDays, addMonthsClamped, diffDays, isDateKey, isoWeekday, maxKey, minKey, parseDateKey } from './dates'
import { goesPastDebt, isPerson } from './people'
import { walletProblem } from './validation'

export type Schedule = Pick<
  Recurring,
  'frequency' | 'interval' | 'dayOfWeek' | 'dayOfMonth' | 'monthOfYear' | 'startDate' | 'endDate' | 'maxCount'
>

/** The last day that can be written as a DateKey. */
const LAST_DAY: DateKey = '9999-12-31'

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

/** How many occurrences come before a date, so also the number of the first one on or after it. Worked out, not counted: a schedule can run for ages. */
function occurrencesBefore(s: Schedule, first: DateKey, date: DateKey): number {
  const interval = Math.max(1, s.interval || 1)
  if (s.frequency === 'daily' || s.frequency === 'weekly') {
    return Math.max(0, Math.ceil(diffDays(first, date) / (s.frequency === 'weekly' ? 7 * interval : interval)))
  }
  const [a, b] = [parseDateKey(first), parseDateKey(date)]
  const months = (b.year - a.year) * 12 + b.month - a.month
  const n = Math.max(0, Math.ceil(months / (s.frequency === 'yearly' ? 12 * interval : interval)))
  // In the month of the date itself, it can still be too early. After the year 9999 it never is.
  const candidate = nthOccurrence(s, first, n)
  return isDateKey(candidate) && candidate < date ? n + 1 : n
}

/** The occurrences in [from, to] (inclusive), honouring startDate, endDate, interval and maxCount (counted from the very first one): the number of the first of them, and the one after the last. */
function numbersBetween(s: Schedule, first: DateKey, from: DateKey, to: DateKey): [start: number, end: number] {
  const last = minKey(to, s.endDate ?? to)
  const before = occurrencesBefore(s, first, last)
  const end = nthOccurrence(s, first, before) === last ? before + 1 : before
  return [occurrencesBefore(s, first, from), Math.min(end, s.maxCount || Infinity)]
}

/** All occurrence dates in [from, to] (inclusive), or the first `most` of them. */
export function occurrencesBetween(s: Schedule, from: DateKey, to: DateKey, most = Infinity): DateKey[] {
  const first = firstOccurrence(s)
  const [start, end] = numbersBetween(s, first, from, to)
  const dates: DateKey[] = []
  for (let n = start; n < Math.min(end, start + most); n++) dates.push(nthOccurrence(s, first, n))
  return dates
}

/** The first date the catch-up hasn't handled yet. */
const unhandledFrom = (r: Pick<Recurring, 'startDate' | 'lastProcessedDate'>): DateKey => (r.lastProcessedDate ? addDays(r.lastProcessedDate, 1) : r.startDate)

/** Dates the catch-up must handle: since the last processed date (exclusive) up to today (FR-7.4), or the first `most` of them. */
export function dueDates(r: Schedule & Pick<Recurring, 'lastProcessedDate'>, today: DateKey, most?: number): DateKey[] {
  return isBehind(r, today) ? occurrencesBetween(r, unhandledFrom(r), today, most) : []
}

/** What makes an occurrence unique: a schedule has at most one per date. */
export const occurrenceKey = (recurringId: string, date: DateKey) => `${recurringId}|${date}`

/** "Sudah dibayar" made it (`markPaid`, FR-4.5). "Lewati" changes one that was waiting, so that one has a later `updatedAt`. */
export const isPaidByHand = ({ status, createdAt, updatedAt }: RecurringOccurrence) => status === 'skipped' && createdAt === updatedAt

/** Whether the catch-up still has days to handle for a schedule. */
export const isBehind = (r: Pick<Recurring, 'lastProcessedDate'>, today: DateKey) => !r.lastProcessedDate || r.lastProcessedDate < today

/**
 * How many missed dates the app records by itself (FR-7.4). Real use stays far below it: ten
 * daily schedules in an app that nobody opened for five years come to 18,250. More than this is a
 * wrong year or a phone whose date is wrong, and would fill the app with transactions.
 */
export const MAX_MISSED = 20_000

/** More dates than the app records by itself: how many, and which schedule has the most of them. */
export interface TooManyMissed extends Pick<Recurring, 'name' | 'startDate'> {
  dates: number
}

/** Whether the schedules together missed more dates than `MAX_MISSED`. Then nothing is recorded and nothing is lost: they stay behind, and Beranda says so. */
export function tooManyMissed(recurring: Recurring[], today: DateKey): TooManyMissed | null {
  const behind = recurring
    .filter((r) => !r.paused && isBehind(r, today))
    .map((r) => {
      const [start, end] = numbersBetween(r, firstOccurrence(r), unhandledFrom(r), today)
      return { schedule: r, dates: Math.ceil(Math.max(0, end - start)) }
    })
  const dates = behind.reduce((sum, r) => sum + r.dates, 0)
  if (dates <= MAX_MISSED) return null
  const { name, startDate } = behind.reduce((a, b) => (b.dates > a.dates ? b : a)).schedule
  return { dates, name, startDate }
}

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
  /** False when it stopped after `most` dates, and there may be more to do. */
  finished: boolean
}

/**
 * The schedules with what adds to a debt before what pays it back (FR-11.5), so that nothing waits because of its
 * place in the list: first everything that is no transfer with a person, then the loans, then one person who pays
 * another for the user, which can be both, and then the payments. What a transfer is depends on who owes whom, so
 * that is only asked once the others are in `balances`.
 */
function* debtsFirst(recurring: Recurring[], people: Map<string, Wallet>, balances: Map<string, number>, today: DateKey): Generator<Recurring> {
  const withPerson = ({ template: { type, walletId, toWalletId = '' } }: Recurring) => type === 'transfer' && (people.has(walletId) || people.has(toWalletId))
  yield* recurring.filter((r) => !withPerson(r))
  const transfers = recurring.filter(withPerson).map((r) => {
    const adds = debtChanges(people, balances, { ...r.template, date: today }, today).map(({ before, after }) => before * (after - before) > 0)
    return { r, place: adds.every(Boolean) ? 0 : adds.some(Boolean) ? 1 : 2 }
  })
  for (const { r } of transfers.sort((a, b) => a.place - b.place)) yield r
}

/**
 * Everything the schedules still have to do up to today (FR-7.4): one occurrence per missed
 * date, with its transaction in "Otomatis" mode. A date that already has an occurrence
 * (pending, done or skipped) is left alone. Nothing is recorded in an archived wallet: those
 * wait for another wallet, also in "Otomatis" mode. So does a transfer with a person that goes
 * past what is owed (FR-11.5), which is why `transactions` has at least all of theirs. The daily
 * run and the restore preview both use this, so what a preview says is what gets recorded. With
 * `most` it stops after that many dates; the schedule it was at then says how far it got, and the
 * next call goes on from there.
 */
export function catchUp(
  data: { recurring: Recurring[]; recurringOccurrences: RecurringOccurrence[]; wallets: Wallet[]; transactions: Transaction[] },
  today: DateKey,
  newId: () => string,
  now = Date.now(),
  most = Infinity,
): CatchUp {
  const handled = new Set(data.recurringOccurrences.map((o) => occurrenceKey(o.recurringId, o.date)))
  const result: CatchUp = { transactions: [], occurrences: [], schedules: [], finished: true }
  const people = new Map(data.wallets.filter(isPerson).map((person) => [person.id, person]))
  /** Of the people: today's, with what is recorded here on top. */
  const balances = computeBalances([...people.values()], data.transactions, today)
  let left = most
  for (const r of debtsFirst(data.recurring, people, balances, today)) {
    if (!isBehind(r, today)) continue
    const records = r.mode === 'auto' && !walletProblem(r.template, data.wallets)
    // Paused schedules skip the dates they were paused for instead of catching up later (FR-7.6).
    const dates = r.paused ? [] : dueDates(r, today, left)
    for (const date of dates) {
      if (handled.has(occurrenceKey(r.id, date))) continue
      const occurrence: RecurringOccurrence = { id: newId(), recurringId: r.id, date, status: 'pending', createdAt: now, updatedAt: now }
      result.occurrences.push(occurrence)
      if (!records) continue
      const tx = transactionFromTemplate(r, date, r.template.amount, newId(), now)
      const changes = debtChanges(people, balances, tx, today)
      if (tx.type === 'transfer' && changes.some(({ before, after }) => goesPastDebt(before, after))) continue
      for (const { person, after } of changes) balances.set(person.id, after)
      result.transactions.push(tx)
      occurrence.status = 'done'
      occurrence.transactionId = tx.id
    }
    left -= dates.length
    if (left === 0) {
      if (dates.length) result.schedules.push({ ...r, lastProcessedDate: dates.at(-1) })
      return { ...result, finished: false }
    }
    result.schedules.push({ ...r, lastProcessedDate: today })
  }
  return result
}

/** Next occurrence on/after `from` that wasn't `skipped`, or null when the schedule has ended. */
export function nextOccurrence(s: Schedule, from: DateKey, skipped?: Set<DateKey>): DateKey | null {
  let [next] = occurrencesBetween(s, from, LAST_DAY, 1)
  while (next && skipped?.has(next)) [next] = occurrencesBetween(s, addDays(next, 1), LAST_DAY, 1)
  return next ?? null
}

/** Whether the schedule will still record something: not paused, and not past its last occurrence. */
export function isActiveSchedule(r: Schedule & Pick<Recurring, 'paused' | 'lastProcessedDate'>): boolean {
  return !r.paused && nextOccurrence(r, maxKey(unhandledFrom(r), r.startDate)) !== null
}

/**
 * The date up to which a schedule counts as handled although it is still to come, because the date
 * of the phone was once ahead (FR-7.4): it records nothing until then. Null for a single day, which
 * is what travelling to another time zone does, and for a schedule with nothing left to record.
 */
export function waitsUntil(r: Schedule & Pick<Recurring, 'paused' | 'lastProcessedDate'>, today: DateKey): DateKey | null {
  const handled = r.lastProcessedDate
  return !r.paused && handled && handled > addDays(today, 1) && nextOccurrence(r, today) ? handled : null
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
