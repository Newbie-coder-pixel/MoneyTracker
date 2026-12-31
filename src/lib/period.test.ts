import { describe, expect, it } from 'vitest'
import { addDays, addMonthsClamped, diffDays, eachDay, isoWeekday } from './dates'
import {
  daysRemaining,
  monthPeriodByKey,
  monthPeriodLabel,
  monthPeriodName,
  monthPeriodOf,
  overrideRange,
  percentChange,
  periodConfig,
  scheduledStart,
  shiftMonthKey,
  shiftOffWeekend,
  shiftWeek,
  weekPeriodOf,
} from './period'

describe('dates', () => {
  it('adds days across month and year boundaries', () => {
    expect(addDays('2026-09-30', 1)).toBe('2026-10-01')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })

  it('survives DST transitions (local-noon math)', () => {
    // Europe/US DST shifts shouldn't matter; check a long span stays exact.
    expect(diffDays('2026-01-01', '2027-01-01')).toBe(365)
    expect(eachDay('2026-03-27', '2026-03-31')).toHaveLength(5)
    expect(eachDay('2026-03-31', '2026-03-30')).toEqual([])
    // The next day is in the year 10000, which as text comes before 9999. A link in a crafted file could ask for it.
    expect(eachDay('9999-12-30', '9999-12-31')).toEqual(['9999-12-30', '9999-12-31'])
  })

  it('clamps month arithmetic to the last day', () => {
    expect(addMonthsClamped(2026, 1, 1, 31)).toBe('2026-02-28')
    expect(addMonthsClamped(2028, 1, 1, 31)).toBe('2028-02-29')
    expect(addMonthsClamped(2026, 12, 1, 15)).toBe('2027-01-15')
    expect(addMonthsClamped(2026, 1, -1, 31)).toBe('2025-12-31')
  })

  it('uses ISO weekdays', () => {
    expect(isoWeekday('2026-09-28')).toBe(1) // Monday
    expect(isoWeekday('2026-10-04')).toBe(7) // Sunday
  })
})

describe('month periods', () => {
  it('defaults to calendar months with start day 1', () => {
    expect(monthPeriodOf('2026-02-14', 1)).toEqual({ key: '2026-02', start: '2026-02-01', end: '2026-02-28' })
  })

  it('names the period after the month it starts in (start day 25)', () => {
    // Salary on 25 Sep belongs to "September 2026" = 25 Sep – 24 Oct.
    expect(monthPeriodOf('2026-09-25', 25)).toEqual({ key: '2026-09', start: '2026-09-25', end: '2026-10-24' })
    expect(monthPeriodOf('2026-10-24', 25).key).toBe('2026-09')
    expect(monthPeriodOf('2026-09-24', 25).key).toBe('2026-08')
  })

  it('wraps the year in January', () => {
    expect(monthPeriodOf('2027-01-10', 25)).toEqual({ key: '2026-12', start: '2026-12-25', end: '2027-01-24' })
  })

  it('shifts month keys', () => {
    expect(shiftMonthKey('2026-01', -1)).toBe('2025-12')
    expect(shiftMonthKey('2026-11', 3)).toBe('2027-02')
  })

  it('labels a period by the month it mostly covers, with its range', () => {
    // 25 Sep – 24 Okt is lived in October (deliberate deviation from PRD §6.2).
    expect(monthPeriodLabel(monthPeriodByKey('2026-09', 25))).toBe('Oktober 2026 (25 Sep – 24 Okt)')
    expect(monthPeriodLabel(monthPeriodByKey('2026-09', 15))).toBe('September 2026 (15 Sep – 14 Okt)')
    expect(monthPeriodLabel(monthPeriodByKey('2026-09', 1))).toBe('September 2026')
  })
})

describe('payday periods', () => {
  const endOfMonth = { day: 31, weekend: 'none' as const }

  it('clamps payday 29–31 to the end of shorter months', () => {
    expect(monthPeriodByKey('2026-01', endOfMonth)).toEqual({ key: '2026-01', start: '2026-01-31', end: '2026-02-27' })
    expect(monthPeriodByKey('2026-02', endOfMonth)).toEqual({ key: '2026-02', start: '2026-02-28', end: '2026-03-30' })
    expect(monthPeriodByKey('2028-02', endOfMonth).start).toBe('2028-02-29') // leap year
    expect(monthPeriodByKey('2026-04', { day: 30, weekend: 'none' }).end).toBe('2026-05-29')
  })

  it('puts a salary on the 30th into the period named after the next month', () => {
    const period = monthPeriodOf('2026-11-30', { day: 30, weekend: 'none' })
    expect(period).toEqual({ key: '2026-11', start: '2026-11-30', end: '2026-12-29' })
    expect(monthPeriodName(period)).toBe('Desember 2026')
    expect(monthPeriodOf('2026-11-29', { day: 30, weekend: 'none' }).key).toBe('2026-10')
  })

  it('moves a weekend payday to Friday or Monday', () => {
    // 25 Oct 2026 is a Sunday.
    expect(isoWeekday('2026-10-25')).toBe(7)
    expect(scheduledStart('2026-10', { day: 25, weekend: 'before' })).toBe('2026-10-23')
    expect(scheduledStart('2026-10', { day: 25, weekend: 'after' })).toBe('2026-10-26')
    expect(scheduledStart('2026-10', { day: 25, weekend: 'none' })).toBe('2026-10-25')
    // Saturday 24 Oct 2026 → Friday 23 / Monday 26.
    expect(shiftOffWeekend('2026-10-24', 'before')).toBe('2026-10-23')
    expect(shiftOffWeekend('2026-10-24', 'after')).toBe('2026-10-26')
    expect(shiftOffWeekend('2026-10-21', 'before')).toBe('2026-10-21')
  })

  it('assigns the shifted days to the right period and keeps periods contiguous', () => {
    const rule = { day: 25, weekend: 'before' as const }
    expect(monthPeriodOf('2026-10-23', rule)).toEqual({ key: '2026-10', start: '2026-10-23', end: '2026-11-24' })
    expect(monthPeriodOf('2026-10-22', rule)).toEqual({ key: '2026-09', start: '2026-09-25', end: '2026-10-22' })
    // Every day of two years belongs to exactly one period, with no gaps.
    let previous = monthPeriodOf('2026-01-01', rule)
    for (let d = '2026-01-02'; d <= '2027-12-31'; d = addDays(d, 1)) {
      const p = monthPeriodOf(d, rule)
      if (p.key !== previous.key) {
        expect(p.start).toBe(addDays(previous.end, 1))
        expect(p.key).toBe(shiftMonthKey(previous.key, 1))
      }
      expect(d >= p.start && d <= p.end).toBe(true)
      previous = p
    }
  })

  it('shifts a payday on the 1st back into the previous month', () => {
    // 1 Nov 2026 is a Sunday → salary on Friday 30 Oct starts "November".
    const rule = { day: 1, weekend: 'before' as const }
    expect(monthPeriodOf('2026-10-30', rule)).toEqual({ key: '2026-11', start: '2026-10-30', end: '2026-11-30' })
    expect(monthPeriodName(monthPeriodOf('2026-10-30', rule))).toBe('November 2026')
  })

  it('wraps the year with a shifted payday', () => {
    // 1 Jan 2028 is a Saturday → Friday 31 Dec 2027.
    expect(monthPeriodOf('2027-12-31', { day: 1, weekend: 'before' }).key).toBe('2028-01')
    expect(monthPeriodOf('2027-01-10', { day: 25, weekend: 'before' }).key).toBe('2026-12')
  })

  it('lets one period start earlier or later without touching the others', () => {
    const rule = { day: 25, weekend: 'none' as const, overrides: { '2026-12': '2026-12-22' } }
    expect(monthPeriodByKey('2026-11', rule).end).toBe('2026-12-21')
    expect(monthPeriodByKey('2026-12', rule)).toEqual({ key: '2026-12', start: '2026-12-22', end: '2027-01-24' })
    expect(monthPeriodOf('2026-12-22', rule).key).toBe('2026-12')
    expect(monthPeriodByKey('2027-01', rule).start).toBe('2027-01-25')
  })

  it('ignores overrides outside ±7 days of the schedule', () => {
    expect(overrideRange('2026-12', { day: 25, weekend: 'none' })).toEqual({ min: '2026-12-18', max: '2027-01-01' })
    const rule = { day: 25, weekend: 'none' as const, overrides: { '2026-12': '2026-12-10' } }
    expect(monthPeriodByKey('2026-12', rule).start).toBe('2026-12-25')
  })

  it('reads the config from settings, defaulting to no weekend shift', () => {
    expect(periodConfig({ monthStartDay: 25 })).toEqual({ day: 25, weekend: 'none', overrides: undefined })
  })
})

describe('week periods', () => {
  it('runs Monday to Sunday', () => {
    expect(weekPeriodOf('2026-10-01')).toEqual({ key: '2026-09-28', start: '2026-09-28', end: '2026-10-04' })
    expect(weekPeriodOf('2026-10-04').start).toBe('2026-09-28') // Sunday belongs to the week before
    expect(weekPeriodOf('2026-09-28').start).toBe('2026-09-28')
  })

  it('shifts by whole weeks', () => {
    expect(shiftWeek(weekPeriodOf('2026-10-01'), -1).start).toBe('2026-09-21')
  })
})

describe('daysRemaining', () => {
  const period = monthPeriodByKey('2026-09', 1)
  it('counts today', () => {
    expect(daysRemaining(period, '2026-09-30')).toBe(1)
    expect(daysRemaining(period, '2026-09-01')).toBe(30)
  })
  it('is 0 after the period and full before it', () => {
    expect(daysRemaining(period, '2026-10-01')).toBe(0)
    expect(daysRemaining(period, '2026-08-01')).toBe(30)
  })
})

describe('percentChange', () => {
  it('returns null ("Baru") when the previous period was 0', () => {
    expect(percentChange(100, 0)).toBeNull()
  })
  it('computes the change', () => {
    expect(percentChange(88, 100)).toBeCloseTo(-12)
    expect(percentChange(150, 100)).toBe(50)
  })
})
