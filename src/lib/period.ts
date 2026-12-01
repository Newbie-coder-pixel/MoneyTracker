import type { DateKey, WeekendRule } from '../db/types'
import { addDays, dateFromKey, daysInMonth, diffDays, formatDayShort, isoWeekday, makeDateKey, parseDateKey } from './dates'

export interface Period {
  /** Month periods: `YYYY-MM` of the month the period starts in (stable storage key for budgets); week periods: the Monday's DateKey. */
  key: string
  start: DateKey
  /** Inclusive. */
  end: DateKey
}

export type { WeekendRule }

/**
 * How month periods are cut, from the user's payday setting. `day` is 1–31; days
 * past the month's end clamp to its last day, so 31 means "last day of the month".
 * `overrides` moves the start of a single period (e.g. salary paid early before a
 * holiday), keyed by period key.
 */
export interface PeriodConfig {
  day: number
  weekend: WeekendRule
  overrides?: Record<string, DateKey>
}

/** A bare number is a start day with no weekend shift (the original behaviour). */
export type PeriodRule = number | PeriodConfig

/** How far a single period's start may be moved from its scheduled date. */
export const OVERRIDE_MAX_DAYS = 7

const toConfig = (rule: PeriodRule): PeriodConfig => (typeof rule === 'number' ? { day: rule, weekend: 'none' } : rule)

/** Builds the period config from stored settings. */
export function periodConfig(settings: { monthStartDay: number; paydayWeekend?: WeekendRule; periodOverrides?: Record<string, DateKey> }): PeriodConfig {
  return { day: settings.monthStartDay, weekend: settings.paydayWeekend ?? 'none', overrides: settings.periodOverrides }
}

/** Moves a Saturday/Sunday to the previous Friday or next Monday. */
export function shiftOffWeekend(date: DateKey, rule: WeekendRule): DateKey {
  const weekday = isoWeekday(date)
  if (rule === 'none' || weekday < 6) return date
  return rule === 'before' ? addDays(date, 5 - weekday) : addDays(date, 8 - weekday)
}

/** The payday-derived start of a period, ignoring any override. */
export function scheduledStart(key: string, rule: PeriodRule): DateKey {
  const { day, weekend } = toConfig(rule)
  const [year, month] = key.split('-').map(Number)
  return shiftOffWeekend(makeDateKey(year, month, Math.min(day, daysInMonth(year, month))), weekend)
}

/** The allowed range for a period's override: scheduled start ± OVERRIDE_MAX_DAYS. */
export function overrideRange(key: string, rule: PeriodRule): { min: DateKey; max: DateKey } {
  const scheduled = scheduledStart(key, rule)
  return { min: addDays(scheduled, -OVERRIDE_MAX_DAYS), max: addDays(scheduled, OVERRIDE_MAX_DAYS) }
}

function periodStart(key: string, rule: PeriodRule): DateKey {
  const override = toConfig(rule).overrides?.[key]
  if (override) {
    const { min, max } = overrideRange(key, rule)
    // Out-of-range values (hand-edited backups) are ignored rather than trusted.
    if (override >= min && override <= max) return override
  }
  return scheduledStart(key, rule)
}

export function monthPeriodByKey(key: string, rule: PeriodRule): Period {
  return { key, start: periodStart(key, rule), end: addDays(periodStart(shiftMonthKey(key, 1), rule), -1) }
}

/**
 * The month period containing a date. Starts can move into the previous month
 * (weekend shift, overrides) or past the date's own day, so the candidates are
 * the date's month and its neighbours; the latest start on/before the date wins.
 */
export function monthPeriodOf(date: DateKey, rule: PeriodRule): Period {
  const { year, month } = parseDateKey(date)
  const own = `${year}-${String(month).padStart(2, '0')}`
  for (const offset of [1, 0, -1, -2]) {
    const key = shiftMonthKey(own, offset)
    if (periodStart(key, rule) <= date) return monthPeriodByKey(key, rule)
  }
  return monthPeriodByKey(shiftMonthKey(own, -1), rule)
}

export function shiftMonthKey(key: string, months: number): string {
  const [year, month] = key.split('-').map(Number)
  const index = year * 12 + (month - 1) + months
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`
}

/** Week period, Monday to Sunday (PRD §6.2). */
export function weekPeriodOf(date: DateKey): Period {
  const start = addDays(date, 1 - isoWeekday(date))
  return { key: start, start, end: addDays(start, 6) }
}

export function shiftWeek(period: Period, weeks: number): Period {
  return weekPeriodOf(addDays(period.start, weeks * 7))
}

export function periodLength(period: Period): number {
  return diffDays(period.start, period.end) + 1
}

/** Days left in the period, counting today; 0 once the period is over. */
export function daysRemaining(period: Period, today: DateKey): number {
  if (today > period.end) return 0
  if (today < period.start) return periodLength(period)
  return diffDays(today, period.end) + 1
}

export function inPeriod(date: DateKey, period: Period): boolean {
  return date >= period.start && date <= period.end
}

const monthName = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' })

/**
 * The month that covers most of the period, which is the month the money is lived
 * in: payday 30 Nov → 30 Nov – 29 Dec is "Desember 2026". Deliberate deviation
 * from PRD §6.2 (which named it after the start month); the storage key is
 * unchanged, only the label.
 */
export function monthPeriodName(period: Period): string {
  return monthName.format(namingDate(period))
}

const monthShort = new Intl.DateTimeFormat('id-ID', { month: 'short' })

/** "Des", for chart axes; same month as monthPeriodName. */
export function monthPeriodShortName(period: Period): string {
  return monthShort.format(namingDate(period))
}

const namingDate = (period: Period) => dateFromKey(addDays(period.start, Math.floor(periodLength(period) / 2)))

/** "Desember 2026 (30 Nov – 29 Des)" when the period isn't a calendar month. */
export function monthPeriodLabel(period: Period): string {
  const name = monthPeriodName(period)
  const { year, month } = parseDateKey(period.start)
  const calendar = period.start.endsWith('-01') && period.end === makeDateKey(year, month, daysInMonth(year, month))
  if (calendar) return name
  return `${name} (${formatDayShort(period.start)} – ${formatDayShort(period.end)})`
}

/** "28 Sep – 4 Okt" */
export function weekPeriodLabel(period: Period): string {
  return `${formatDayShort(period.start)} – ${formatDayShort(period.end)}`
}

/**
 * Percentage change vs the previous period; null when the previous value is 0
 * (shown as "Baru", PRD §6.2).
 */
export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return null
  return ((current - previous) / previous) * 100
}
