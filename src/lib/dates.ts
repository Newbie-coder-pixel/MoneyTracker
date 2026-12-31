import type { DateKey, TimeKey } from '../db/types'
import { getLocale, t } from '../i18n'

// All date math works on local calendar dates (`YYYY-MM-DD`) so that time zones and
// DST can never shift a transaction to another day. Date objects are created at local
// noon, which is safe from DST edges.

const pad = (n: number, length = 2) => String(n).padStart(length, '0')

export function toDateKey(date: Date): DateKey {
  return makeDateKey(date.getFullYear(), date.getMonth() + 1, date.getDate())
}

export function toTimeKey(date: Date): TimeKey {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** The moment in the name of a file, "2026-12-30 2150". Without a ":", which the Files app of an iPhone refuses. */
export function fileStamp(date: Date): string {
  return `${toDateKey(date)} ${toTimeKey(date).replace(':', '')}`
}

/** `YYYY-MM-DD` of a day that exists: not 30 February, not month 13. */
export function isDateKey(value: unknown): value is DateKey {
  if (typeof value !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])-\d\d$/.test(value)) return false
  const { year, month, day } = parseDateKey(value)
  return day >= 1 && day <= daysInMonth(year, month)
}

/** Four digits for the year too: keys are compared as text. */
export function makeDateKey(year: number, month1: number, day: number): DateKey {
  return `${pad(year, 4)}-${pad(month1)}-${pad(day)}`
}

export function parseDateKey(key: DateKey): { year: number; month: number; day: number } {
  const [year, month, day] = key.split('-').map(Number)
  return { year, month, day }
}

export function dateFromKey(key: DateKey): Date {
  const { year, month, day } = parseDateKey(key)
  return new Date(year, month - 1, day, 12)
}

export function todayKey(now = new Date()): DateKey {
  return toDateKey(now)
}

export function addDays(key: DateKey, days: number): DateKey {
  const d = dateFromKey(key)
  d.setDate(d.getDate() + days)
  return toDateKey(d)
}

export function daysInMonth(year: number, month1: number): number {
  return new Date(year, month1, 0).getDate()
}

/** Same day-of-month N months later, clamped to the last day (Jan 31 + 1 → Feb 28/29). */
export function addMonthsClamped(year: number, month1: number, months: number, day: number): DateKey {
  const index = year * 12 + (month1 - 1) + months
  const y = Math.floor(index / 12)
  const m = (index % 12) + 1
  return makeDateKey(y, m, Math.min(day, daysInMonth(y, m)))
}

/** Whole days from a to b (b − a). */
export function diffDays(a: DateKey, b: DateKey): number {
  return Math.round((dateFromKey(b).getTime() - dateFromKey(a).getTime()) / 86_400_000)
}

/** ISO weekday: 1 = Monday … 7 = Sunday. */
export function isoWeekday(key: DateKey): number {
  const day = dateFromKey(key).getDay()
  return day === 0 ? 7 : day
}

export function minKey(a: DateKey, b: DateKey): DateKey {
  return a < b ? a : b
}

export function maxKey(a: DateKey, b: DateKey): DateKey {
  return a > b ? a : b
}

/** Inclusive list of every date from start to end. Counted and not compared, because as text the year 10000 comes before 9999. */
export function eachDay(start: DateKey, end: DateKey): DateKey[] {
  return Array.from({ length: Math.max(0, diffDays(start, end) + 1) }, (_, i) => addDays(start, i))
}

// Formatters follow the chosen language; building one is slow, so each locale+style is cached.
const formatters = new Map<string, Intl.DateTimeFormat>()

/** A cached Intl.DateTimeFormat for the current language. */
export function dateFormatter(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const locale = getLocale()
  const key = `${locale}|${JSON.stringify(options)}`
  let formatter = formatters.get(key)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, options)
    formatters.set(key, formatter)
  }
  return formatter
}

const format = (options: Intl.DateTimeFormatOptions) => (key: DateKey) => dateFormatter(options).format(dateFromKey(key))

/** "Senin, 29 Sep 2026" */
export const formatDayLong = format({ weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })
/** "29 Sep" */
export const formatDayShort = format({ day: 'numeric', month: 'short' })
/** "29 Sep 2026" */
export const formatDayShortYear = format({ day: 'numeric', month: 'short', year: 'numeric' })
/** "Sen" */
export const formatWeekdayShort = format({ weekday: 'short' })
/** "September 2026" */
export const formatMonthYear = format({ month: 'long', year: 'numeric' })
/** "Sep" */
export const formatMonthShort = format({ month: 'short' })

/** A moment (epoch ms or ISO string) as "29 Sep 2026, 21.05", e.g. when a backup was made. */
export function formatDateTime(value: number | string): string {
  return new Date(value).toLocaleString(getLocale(), { dateStyle: 'medium', timeStyle: 'short' })
}

/** "Hari ini", "Kemarin", or the long date. */
export function formatRelativeDay(key: DateKey, today = todayKey()): string {
  if (key === today) return t().dates.today
  if (key === addDays(today, -1)) return t().dates.yesterday
  return formatDayLong(key)
}
