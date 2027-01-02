import { describe, expect, it, vi } from 'vitest'
import type { DateKey, Frequency, Recurring, RecurringOccurrence, Transaction, Wallet } from '../db/types'
import { upcomingBills } from './bills'
import { daysInMonth, eachDay, isDateKey, isoWeekday, parseDateKey } from './dates'
import { catchUp, describeSchedule, dueDates, MAX_MISSED, nextOccurrence, occurrencesBetween, tooManyMissed, waitsUntil, type Schedule } from './recurring'

const monthly = (over: Partial<Schedule> = {}): Schedule => ({
  frequency: 'monthly',
  interval: 1,
  dayOfMonth: 31,
  startDate: '2026-08-31',
  ...over,
})

describe('monthly on the 31st (acceptance)', () => {
  it('falls on 30 Sep and 28/29 Feb', () => {
    expect(occurrencesBetween(monthly(), '2026-09-01', '2026-10-31')).toEqual(['2026-09-30', '2026-10-31'])
    expect(occurrencesBetween(monthly(), '2027-02-01', '2027-02-28')).toEqual(['2027-02-28'])
    expect(occurrencesBetween(monthly({ startDate: '2027-12-31' }), '2028-02-01', '2028-02-29')).toEqual(['2028-02-29'])
  })

  it('starts next month when startDate is after the day', () => {
    expect(occurrencesBetween(monthly({ dayOfMonth: 1, startDate: '2026-09-15' }), '2026-09-01', '2026-11-30')).toEqual([
      '2026-10-01',
      '2026-11-01',
    ])
  })
})

describe('catchUp', () => {
  const kos: Recurring = {
    ...monthly({ dayOfMonth: 1, startDate: '2026-08-01' }),
    id: 'kos',
    name: 'Kos',
    template: { type: 'expense', amount: 1_500_000, categoryId: 'cat-housing', walletId: 'bca', note: '' },
    mode: 'auto',
    paused: false,
    createdAt: 1,
  }
  const wallets = [{ id: 'bca', name: 'BCA' }, { id: 'old', name: 'Lama', archived: true }] as Wallet[]
  const run = (over: Partial<Recurring>, handled: string[] = []) => {
    let n = 0
    const recurringOccurrences = handled.map((date) => ({ id: date, recurringId: 'kos', date, status: 'skipped' as const, createdAt: 1, updatedAt: 1 }))
    return catchUp({ recurring: [{ ...kos, ...over }], recurringOccurrences, wallets, transactions: [] }, '2026-10-05', () => `new-${++n}`, 9)
  }

  it('records every missed date once, except those already handled', () => {
    const { transactions, occurrences, schedules } = run({ lastProcessedDate: '2026-08-15' }, ['2026-09-01'])
    expect(transactions).toEqual([
      { id: 'new-2', type: 'expense', amount: 1_500_000, categoryId: 'cat-housing', walletId: 'bca', date: '2026-10-01', time: '00:00', note: 'Kos', recurringId: 'kos', occurrenceDate: '2026-10-01', createdAt: 9, updatedAt: 9 },
    ])
    expect(occurrences).toEqual([{ id: 'new-1', recurringId: 'kos', date: '2026-10-01', status: 'done', transactionId: 'new-2', createdAt: 9, updatedAt: 9 }])
    expect(schedules).toMatchObject([{ id: 'kos', lastProcessedDate: '2026-10-05' }])
  })

  it('leaves them waiting when the schedule asks first, or its wallet is archived', () => {
    for (const over of [{ mode: 'confirm' as const }, { template: { ...kos.template, walletId: 'old' } }]) {
      const { transactions, occurrences } = run(over)
      expect(transactions).toEqual([])
      expect(occurrences.map((o) => [o.date, o.status])).toEqual([['2026-08-01', 'pending'], ['2026-09-01', 'pending'], ['2026-10-01', 'pending']])
    }
  })

  it('skips the dates of a paused schedule for good, and does nothing twice a day', () => {
    expect(run({ paused: true })).toMatchObject({ transactions: [], occurrences: [], schedules: [{ lastProcessedDate: '2026-10-05' }] })
    expect(run({ lastProcessedDate: '2026-10-05' })).toEqual({ transactions: [], occurrences: [], schedules: [], finished: true })
  })

  it('can be done in steps, which together come to the same', () => {
    const daily: Recurring = { ...kos, id: 'kopi', frequency: 'daily', dayOfMonth: undefined, startDate: '2026-09-20' }
    const paused: Recurring = { ...kos, id: 'jeda', paused: true }
    const all = (most: number) => {
      const skipped: RecurringOccurrence = { id: 'x', recurringId: 'kopi', date: '2026-09-22', status: 'skipped', createdAt: 1, updatedAt: 1 }
      const data = { recurring: [kos, daily, paused], recurringOccurrences: [skipped], wallets, transactions: [] }
      const dates: string[] = []
      for (let step = 1; ; step++) {
        const { transactions, occurrences, schedules, finished } = catchUp(data, '2026-10-05', () => 'id', 9, most)
        expect(occurrences.length).toBeLessThanOrEqual(most)
        expect(transactions).toHaveLength(occurrences.length)
        dates.push(...occurrences.map((o) => `${o.recurringId} ${o.date}`))
        data.recurringOccurrences.push(...occurrences)
        data.recurring = data.recurring.map((r) => schedules.find((s) => s.id === r.id) ?? r)
        if (finished) return { dates, data, step }
      }
    }
    const once = all(Infinity)
    expect(once).toMatchObject({ step: 1, dates: { length: 3 + 15 } })
    for (const most of [1, 3, 7, 18]) {
      const steps = all(most)
      expect(steps.dates).toEqual(once.dates)
      expect(steps.data.recurring).toEqual(once.data.recurring)
      expect(steps.step).toBeGreaterThan(1)
    }
  })
})

describe('catchUp with people (FR-11.5)', () => {
  const today = '2026-10-05'
  const wallet = (id: string, over: Partial<Wallet> = {}) => ({ id, name: id, type: 'person', initialBalance: 0, initialDate: '2000-01-01', ...over }) as Wallet
  const wallets = [wallet('bca', { type: 'bank' }), wallet('riski'), wallet('dina')]
  const monthlyOn = (dayOfMonth: number, walletId: string, toWalletId: string | undefined, amount: number, over: Partial<Recurring> = {}): Recurring => ({
    ...monthly({ dayOfMonth, startDate: '2026-08-01' }), id: `${walletId} ${toWalletId} ${dayOfMonth}`, name: 'Cicilan', mode: 'auto', paused: false, createdAt: 1, ...over,
    template: toWalletId ? { type: 'transfer', amount, walletId, toWalletId, note: '' } : { type: 'expense', amount, walletId, categoryId: 'food', note: '' },
  })
  const tx = (type: Transaction['type'], amount: number, walletId: string, toWalletId?: string, date = '2026-08-01') => ({ id: `${walletId}${amount}`, type, amount, walletId, toWalletId, date }) as Transaction
  /** What the user owes Riski: 400.000. */
  const debt = tx('expense', 400_000, 'riski')
  /** What becomes of every date, in the order they are handled, and who waits. */
  const run = (recurring: Recurring[], transactions: Transaction[], over: { wallets?: Wallet[]; most?: number } = {}) => {
    const result = catchUp({ recurring, recurringOccurrences: [], wallets: over.wallets ?? wallets, transactions }, today, () => 'id', 9, over.most)
    return result.occurrences.map((o) => `${o.date} ${o.status}`)
  }

  it('records a repayment as long as it is owed, and lets the one that is too much wait', () => {
    // 400.000 → 250.000 → 100.000, and the third is 50.000 too much.
    expect(run([monthlyOn(1, 'bca', 'riski', 150_000)], [debt])).toEqual(['2026-08-01 done', '2026-09-01 done', '2026-10-01 pending'])
    // Exactly the last one is fine. What comes after it would be a loan.
    expect(run([monthlyOn(1, 'bca', 'riski', 200_000)], [debt])).toEqual(['2026-08-01 done', '2026-09-01 done', '2026-10-01 pending'])
    // One that waits changes nothing, so a smaller one of another schedule still fits.
    const both = [monthlyOn(1, 'bca', 'riski', 300_000), monthlyOn(5, 'bca', 'riski', 50_000, { startDate: '2026-09-05' })]
    expect(run(both, [debt])).toEqual(['2026-08-01 done', '2026-09-01 pending', '2026-10-01 pending', '2026-09-05 done', '2026-10-05 done'])
  })

  it('does the same when they pay the user back', () => {
    const loan = tx('transfer', 400_000, 'bca', 'riski')
    expect(run([monthlyOn(1, 'riski', 'bca', 150_000)], [loan])).toEqual(['2026-08-01 done', '2026-09-01 done', '2026-10-01 pending'])
  })

  it('goes by what is owed today, with what was paid by hand since', () => {
    const paid = tx('transfer', 390_000, 'bca', 'riski', '2026-10-04')
    expect(run([monthlyOn(1, 'bca', 'riski', 10_000)], [debt, paid])).toEqual(['2026-08-01 done', '2026-09-01 pending', '2026-10-01 pending'])
    // That is a "Terjadwal" one: it pays nothing yet.
    expect(run([monthlyOn(1, 'bca', 'riski', 10_000)], [debt, { ...paid, date: '2026-10-06' }])).toEqual(['2026-08-01 done', '2026-09-01 done', '2026-10-01 done'])
  })

  it('lends more to someone who owes the user already, but does not make the first loan by itself', () => {
    const lend = monthlyOn(1, 'bca', 'riski', 100_000)
    expect(run([lend], [tx('transfer', 5_000, 'bca', 'riski')])).toEqual(['2026-08-01 done', '2026-09-01 done', '2026-10-01 done'])
    expect(run([lend], [])).toEqual(['2026-08-01 pending', '2026-09-01 pending', '2026-10-01 pending'])
  })

  it('counts what the person pays for the user by schedule first, wherever that is in the list', () => {
    const repay = monthlyOn(1, 'bca', 'riski', 60_000)
    const netflix = monthlyOn(3, 'riski', undefined, 60_000)
    for (const recurring of [[repay, netflix], [netflix, repay]]) {
      expect(run(recurring, [])).toEqual(['2026-08-03 done', '2026-09-03 done', '2026-10-03 done', '2026-08-01 done', '2026-09-01 done', '2026-10-01 done'])
    }
    // An expense never waits for this: it is no payment of a debt.
    expect(run([netflix], [tx('transfer', 90_000, 'bca', 'riski')])).toEqual(['2026-08-03 done', '2026-09-03 done', '2026-10-03 done'])
  })

  it('lends before it takes back, so that one schedule does not wait for another that is later in the list', () => {
    const loan = tx('transfer', 300_000, 'bca', 'riski')
    const [lend, takeBack] = [monthlyOn(1, 'bca', 'riski', 200_000), monthlyOn(5, 'riski', 'bca', 200_000)]
    for (const recurring of [[takeBack, lend], [lend, takeBack]]) {
      expect(run(recurring, [loan])).toEqual(['2026-08-01 done', '2026-09-01 done', '2026-10-01 done', '2026-08-05 done', '2026-09-05 done', '2026-10-05 done'])
    }
    // The other way round when it is the user who owes them, which here comes from what they pay by schedule.
    const [borrow, repay] = [monthlyOn(5, 'riski', 'bca', 90_000), monthlyOn(1, 'bca', 'riski', 100_000)]
    expect(run([repay, borrow, monthlyOn(3, 'riski', undefined, 30_000)], [])).toEqual(['03', '05', '01'].flatMap((day) => ['08', '09', '10'].map((month) => `2026-${month}-${day} done`)))
  })

  it('has one person pay the other before the user pays them, because that adds to what the user owes them', () => {
    const debts = [tx('expense', 50_000, 'riski'), tx('expense', 150_000, 'dina')]
    const [repay, through] = [monthlyOn(1, 'bca', 'riski', 65_000), monthlyOn(5, 'riski', 'dina', 50_000)]
    for (const recurring of [[repay, through], [through, repay]]) {
      expect(run(recurring, debts)).toEqual(['2026-08-05 done', '2026-09-05 done', '2026-10-05 done', '2026-08-01 done', '2026-09-01 done', '2026-10-01 done'])
    }
  })

  it('looks at both when one of them pays the other', () => {
    const owed = tx('expense', 400_000, 'dina')
    const loan = tx('transfer', 200_000, 'bca', 'riski')
    // Riski owes enough for one of 150.000.
    expect(run([monthlyOn(1, 'riski', 'dina', 150_000)], [owed, loan])).toEqual(['2026-08-01 done', '2026-09-01 pending', '2026-10-01 pending'])
    expect(run([monthlyOn(1, 'riski', 'dina', 50_000)], [owed, loan])).toEqual(['2026-08-01 done', '2026-09-01 done', '2026-10-01 done'])
  })

  it('waits for someone who is archived, like for a wallet, and looks at no date from before what was owed at the start', () => {
    const archived = wallets.map((w) => (w.id === 'riski' ? { ...w, archived: true } : w))
    expect(run([monthlyOn(1, 'bca', 'riski', 1_000)], [debt], { wallets: archived })).toEqual(['2026-08-01 pending', '2026-09-01 pending', '2026-10-01 pending'])
    const opened = [wallets[0], wallet('riski', { initialBalance: -100_000, initialDate: '2026-09-20' })]
    expect(run([monthlyOn(1, 'bca', 'riski', 90_000)], [], { wallets: opened })).toEqual(['2026-08-01 done', '2026-09-01 done', '2026-10-01 done'])
  })

  it('comes to the same in steps, when each step reads what the one before it recorded', () => {
    const all = (most: number) => {
      const data = { recurring: [monthlyOn(1, 'bca', 'riski', 160_000), monthlyOn(5, 'riski', 'bca', 10_000), monthlyOn(3, 'riski', undefined, 20_000)], recurringOccurrences: [] as RecurringOccurrence[], wallets, transactions: [debt] }
      for (let n = 0; ; ) {
        const { transactions, occurrences, schedules, finished } = catchUp(data, today, () => `${most} ${++n}`, 9, most)
        data.recurringOccurrences.push(...occurrences)
        data.transactions.push(...transactions)
        data.recurring = data.recurring.map((r) => schedules.find((s) => s.id === r.id) ?? r)
        if (finished) return data.recurringOccurrences.map((o) => `${o.recurringId} ${o.date} ${o.status}`)
      }
    }
    const once = all(Infinity)
    // 490.000 with what Riski pays and lends, and three times 160.000 fits.
    expect(once.filter((o) => o.startsWith('bca'))).toEqual(['bca riski 1 2026-08-01 done', 'bca riski 1 2026-09-01 done', 'bca riski 1 2026-10-01 done'])
    for (const most of [1, 2, 4]) expect(all(most)).toEqual(once)
  })
})

describe('tooManyMissed', () => {
  const daily = (id: string, startDate: DateKey, over: Partial<Recurring> = {}) => ({ id, name: id, frequency: 'daily', interval: 1, startDate, paused: false, ...over }) as Recurring
  const tenYears = '2016-10-06'

  it('is only for more than any real use comes to', () => {
    // Ten daily schedules in a phone that nobody opened for five years.
    expect(tooManyMissed(Array.from({ length: 10 }, (_, i) => daily(`${i}`, tenYears, { lastProcessedDate: '2021-10-05' })), '2026-10-05')).toBeNull()
    expect(tooManyMissed([], '2026-10-05')).toBeNull()
  })

  it('counts the dates of all schedules together, and names the one with the most', () => {
    const schedules = [daily('new', tenYears), daily('old', '1900-01-01'), daily('done', '1900-01-01', { lastProcessedDate: '9999-12-31' })]
    expect(tooManyMissed(schedules, '2026-10-05')).toEqual({ dates: 3652 + 46_299, name: 'old', startDate: '1900-01-01' })
    // One that is paused, or has ended after a number of times, has nothing to catch up with.
    expect(tooManyMissed([daily('paused', '1900-01-01', { paused: true }), daily('ended', '1900-01-01', { maxCount: 12 })], '2026-10-05')).toBeNull()
  })

  it('starts right after the limit', () => {
    const dates = (n: number) => tooManyMissed([daily('a', '1900-01-01', { maxCount: n })], '2026-10-05')?.dates
    expect([dates(MAX_MISSED), dates(MAX_MISSED + 1)]).toEqual([undefined, MAX_MISSED + 1])
  })
})

describe('waitsUntil: the date of the phone was once ahead (FR-7.4)', () => {
  const today = '2026-12-30'
  const daily = { ...monthly({ frequency: 'daily', startDate: '2026-12-01' }), paused: false }

  it('names the date up to which a schedule counts as handled', () => {
    expect(waitsUntil({ ...daily, lastProcessedDate: '2027-01-01' }, today)).toBe('2027-01-01')
    expect(waitsUntil({ ...daily, lastProcessedDate: '2030-06-15' }, today)).toBe('2030-06-15')
  })

  it('leaves out one day ahead, which is what travelling to another time zone does', () => {
    for (const lastProcessedDate of [undefined, '2026-12-29', today, '2026-12-31']) {
      expect(waitsUntil({ ...daily, lastProcessedDate }, today), `${lastProcessedDate}`).toBeNull()
    }
  })

  it('has nothing to say about a schedule that is paused or has ended, which does not wait for anything', () => {
    expect(waitsUntil({ ...daily, lastProcessedDate: '2027-03-01', paused: true }, today)).toBeNull()
    expect(waitsUntil({ ...daily, lastProcessedDate: '2027-03-01', endDate: '2026-12-29' }, today)).toBeNull()
    expect(waitsUntil({ ...daily, lastProcessedDate: '2027-03-01', maxCount: 5 }, today)).toBeNull()
    expect(waitsUntil({ ...daily, lastProcessedDate: '2027-03-01', endDate: today }, today)).toBe('2027-03-01')
  })
})

describe('dueDates catch-up (acceptance: 3 months unopened)', () => {
  const kos = monthly({ dayOfMonth: 1, startDate: '2026-07-01' })

  it('returns each missed occurrence once', () => {
    expect(dueDates({ ...kos, lastProcessedDate: '2026-07-01' }, '2026-10-05')).toEqual(['2026-08-01', '2026-09-01', '2026-10-01'])
  })

  it('returns nothing when already processed today', () => {
    expect(dueDates({ ...kos, lastProcessedDate: '2026-10-05' }, '2026-10-05')).toEqual([])
  })

  it('includes the start date on first run', () => {
    expect(dueDates({ ...kos, lastProcessedDate: undefined }, '2026-07-01')).toEqual(['2026-07-01'])
  })
})

describe('other frequencies', () => {
  it('daily with interval', () => {
    const s: Schedule = { frequency: 'daily', interval: 2, startDate: '2026-09-01' }
    expect(occurrencesBetween(s, '2026-09-01', '2026-09-07')).toEqual(['2026-09-01', '2026-09-03', '2026-09-05', '2026-09-07'])
  })

  it('weekly on a chosen weekday', () => {
    const s: Schedule = { frequency: 'weekly', interval: 1, dayOfWeek: 5, startDate: '2026-09-28' } // Fridays
    expect(occurrencesBetween(s, '2026-09-28', '2026-10-12')).toEqual(['2026-10-02', '2026-10-09'])
  })

  it('yearly, clamping 29 Feb', () => {
    const s: Schedule = { frequency: 'yearly', interval: 1, monthOfYear: 2, dayOfMonth: 29, startDate: '2028-01-01' }
    expect(occurrencesBetween(s, '2028-01-01', '2030-12-31')).toEqual(['2028-02-29', '2029-02-28', '2030-02-28'])
  })

  it('stops at endDate and maxCount', () => {
    const s = monthly({ dayOfMonth: 15, startDate: '2026-01-01', maxCount: 3 })
    expect(occurrencesBetween(s, '2026-01-01', '2026-12-31')).toEqual(['2026-01-15', '2026-02-15', '2026-03-15'])
    // maxCount counts from the first occurrence even when the window starts later.
    expect(occurrencesBetween(s, '2026-03-01', '2026-12-31')).toEqual(['2026-03-15'])
    const e = monthly({ dayOfMonth: 15, startDate: '2026-01-01', endDate: '2026-02-20' })
    expect(occurrencesBetween(e, '2026-01-01', '2026-12-31')).toEqual(['2026-01-15', '2026-02-15'])
  })
})

describe('nextOccurrence', () => {
  it('finds the next date on or after today', () => {
    expect(nextOccurrence(monthly({ dayOfMonth: 1, startDate: '2026-01-01' }), '2026-09-29')).toBe('2026-10-01')
    expect(nextOccurrence(monthly({ dayOfMonth: 1, startDate: '2026-01-01', maxCount: 2 }), '2026-09-29')).toBeNull()
  })

  it('passes over dates that were skipped, and has none left when the last one was', () => {
    const rent = monthly({ dayOfMonth: 1, startDate: '2026-01-01', endDate: '2027-01-01' })
    const next = (...skipped: DateKey[]) => nextOccurrence(rent, '2026-10-01', new Set(skipped))
    expect([next('2026-09-01'), next('2026-10-01'), next('2026-11-01'), next('2026-10-01', '2026-11-01')]).toEqual(['2026-10-01', '2026-11-01', '2026-10-01', '2026-12-01'])
    expect(next('2026-10-01', '2026-11-01', '2026-12-01', '2027-01-01')).toBeNull()
    // A file can have any number of them in a row.
    expect(nextOccurrence({ frequency: 'daily', interval: 1, startDate: '2026-01-01' }, '2026-01-01', new Set(eachDay('2026-01-01', '2069-12-31')))).toBe('2070-01-01')
  })

  it('finds it however far away it is', () => {
    expect(nextOccurrence({ frequency: 'daily', interval: 1, startDate: '2029-05-05' }, '2026-09-29')).toBe('2029-05-05')
    expect(nextOccurrence({ frequency: 'yearly', interval: 40, startDate: '1990-05-05' }, '2026-09-29')).toBe('2030-05-05')
  })
})

describe('occurrencesBetween', () => {
  const FREQUENCIES: Frequency[] = ['daily', 'weekly', 'monthly', 'yearly']
  const CALENDAR = eachDay('2020-01-01', '2040-12-31').map((date) => {
    const { year, month, day } = parseDateKey(date)
    return { date, month, day, weekday: isoWeekday(date), lastDay: daysInMonth(year, month) }
  })

  type Day = (typeof CALENDAR)[number]
  /** The days of every kind of schedule so far, such as each Tuesday. Kept, because going through the calendar takes long on a busy computer. */
  const daysOf = new Map<string, DateKey[]>()

  /** All dates of a schedule until the calendar ends, found by going through it day by day. */
  function inCalendar(s: Schedule): DateKey[] {
    const start = parseDateKey(s.startDate)
    const [weekday, dayOfMonth, monthOfYear] = [s.dayOfWeek ?? isoWeekday(s.startDate), s.dayOfMonth ?? start.day, s.monthOfYear ?? start.month]
    const isDayOfMonth = (d: Day) => d.day === Math.min(dayOfMonth, d.lastDay)
    const kinds: Record<Frequency, [name: string, isDue: (d: Day) => boolean]> = {
      daily: ['every day', () => true],
      weekly: [`weekday ${weekday}`, (d) => d.weekday === weekday],
      monthly: [`day ${dayOfMonth}`, isDayOfMonth],
      yearly: [`day ${dayOfMonth} of month ${monthOfYear}`, (d) => d.month === monthOfYear && isDayOfMonth(d)],
    }
    const [name, isDue] = kinds[s.frequency]
    const days = daysOf.get(name) ?? CALENDAR.filter(isDue).map(({ date }) => date)
    daysOf.set(name, days)
    return days
      .filter((date) => date >= s.startDate && date <= (s.endDate ?? date))
      .filter((_, i) => i % s.interval === 0)
      .slice(0, s.maxCount)
  }

  it('has the same dates as the calendar, for all kinds of schedules', { timeout: 60_000 }, () => {
    // The same "random" numbers on every run.
    let seed = 7
    const upTo = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    const date = (years: number) => {
      const [year, month] = [2020 + upTo(years), 1 + upTo(12)]
      return `${year}-${String(month).padStart(2, '0')}-${String(1 + upTo(daysInMonth(year, month))).padStart(2, '0')}`
    }
    let found = 0
    for (let i = 0; i < 1500; i++) {
      const frequency = FREQUENCIES[i % 4]
      const s: Schedule = { frequency, interval: 1 + upTo(i % 3 ? 3 : 14), startDate: date(4) }
      if (upTo(4)) s.dayOfWeek = 1 + upTo(7)
      if (upTo(4)) s.dayOfMonth = 1 + upTo(31)
      if (upTo(4)) s.monthOfYear = 1 + upTo(12)
      if (!upTo(3)) s.endDate = date(8)
      if (!upTo(3)) s.maxCount = 1 + upTo(40)
      const [a, b] = [date(8), date(8)]
      const [from, to] = a < b ? [a, b] : [b, a]
      const fromThen = inCalendar(s).filter((date) => date >= from)
      const expected = fromThen.filter((date) => date <= to)
      found += expected.length
      expect(occurrencesBetween(s, from, to), JSON.stringify({ s, from, to })).toEqual(expected)
      expect(nextOccurrence(s, from), JSON.stringify({ s, from })).toBe(fromThen[0] ?? null)
    }
    expect(found).toBeGreaterThan(10_000)
  })

  it('has the dates of today, however long ago the schedule started', () => {
    for (const startDate of ['1700-01-01', '0999-12-30', '0500-06-15']) {
      expect(occurrencesBetween({ frequency: 'daily', interval: 1, startDate }, '2026-12-30', '2027-01-02'), startDate).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'])
      expect(occurrencesBetween({ frequency: 'monthly', interval: 1, dayOfMonth: 31, startDate }, '2026-11-01', '2026-12-31'), startDate).toEqual(['2026-11-30', '2026-12-31'])
    }
  })

  it('only has days that exist, and comes to an end, whatever numbers a file has', () => {
    const [from, to] = ['2026-12-01', '2026-12-31']
    for (const frequency of FREQUENCIES) {
      for (const interval of [1, 1e6, 2 ** 31, 1e300, Number.MAX_VALUE]) {
        for (const startDate of ['0000-01-01', '0050-12-31', '1900-02-28', '2026-12-05', '9999-12-31']) {
          for (const maxCount of [undefined, -1, 0, 0.5, 1e300]) {
            const s: Schedule = { frequency, interval, startDate, maxCount }
            const label = JSON.stringify(s)
            const dates = occurrencesBetween(s, from, to)
            expect(dates.every((date) => isDateKey(date) && date >= from && date <= to), label).toBe(true)
            expect(new Set(dates).size, label).toBe(dates.length)
            const next = nextOccurrence(s, from)
            expect(next === null || isDateKey(next), `${label}: ${next}`).toBe(true)
          }
        }
      }
    }
  })

  it('does not go through every date of hundreds of schedules that run for more than a century', () => {
    const recurring = Array.from({ length: 2000 }, (_, i) => ({ id: `${i}`, name: 'x', frequency: 'daily', interval: 1, startDate: '1900-01-01', lastProcessedDate: '9999-12-31', paused: false, template: { type: 'expense', amount: 1 } }) as Recurring)
    // Counted, because how long it takes depends on what else the computer is doing. Every step through the calendar makes a date.
    let made = 0
    vi.stubGlobal('Date', new Proxy(Date, { construct: (date, parts) => (made++, Reflect.construct(date, parts)) }))
    try {
      expect(upcomingBills({ recurring, handled: new Set(), cards: [], txs: [] }, '2026-10-05', 7)).toHaveLength(14_000)
      expect(tooManyMissed(recurring.map((r) => ({ ...r, lastProcessedDate: undefined })), '2026-10-05')?.dates).toBe(2000 * 46_299)
    } finally {
      vi.unstubAllGlobals()
    }
    expect(made / recurring.length).toBeLessThan(100)
  })
})

describe('describeSchedule', () => {
  it('reads naturally', () => {
    expect(describeSchedule(monthly({ dayOfMonth: 1 }))).toBe('Bulanan • Setiap tgl 1')
    expect(describeSchedule({ frequency: 'weekly', interval: 1, dayOfWeek: 1, startDate: '2026-01-01' })).toBe('Mingguan • Senin')
  })
})
