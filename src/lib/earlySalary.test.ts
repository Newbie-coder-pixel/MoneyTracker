import { describe, expect, it } from 'vitest'
import type { DateKey, Transaction, WeekendRule } from '../db/types'
import { addDays, eachDay } from './dates'
import { earlySalary } from './earlySalary'
import { monthPeriodByKey, monthPeriodOf, overrideRange, type PeriodConfig } from './period'

/** Paid on the last day of the month. */
const LAST_DAY: PeriodConfig = { day: 31, weekend: 'none' }

const salary = (date: DateKey, over: Partial<Transaction> = {}): Transaction => ({
  id: `in ${date}`, type: 'income', amount: 8_000_000, categoryId: 'cat-salary', walletId: 'bank', date, time: '09:00', note: 'Gaji', createdAt: 0, updatedAt: 0, ...over,
})
const ask = (txs: Transaction[], today: DateKey, { rule = LAST_DAY, answered = [] as string[] } = {}) => earlySalary(txs, rule, today, answered)

describe('"Gaji sudah masuk?"', () => {
  it('asks when the salary came in the week before the next period (example of the user)', () => {
    const december = { ids: ['in 2026-12-24'], date: '2026-12-24', period: '2026-12' }
    expect(ask([salary('2026-12-24')], '2026-12-24')).toEqual(december)
    expect(ask([salary('2026-12-24')], '2026-12-30')).toEqual(december)
    // From the 31st on the period has started by itself.
    expect(ask([salary('2026-12-24')], '2026-12-31')).toBeNull()
  })

  it('asks for the seven days before it, and for no other', () => {
    const asked = eachDay('2026-12-15', '2026-12-30').filter((date) => ask([salary(date)], '2026-12-30'))
    expect(asked).toEqual(eachDay('2026-12-24', '2026-12-30'))
  })

  it('does not ask before the money is there', () => {
    expect(ask([salary('2026-12-26')], '2026-12-25')).toBeNull()
    expect(ask([salary('2026-12-26')], '2026-12-26')).not.toBeNull()
  })

  it('only asks about income in the category "Gaji"', () => {
    for (const over of [{ categoryId: 'cat-bonus' }, { categoryId: undefined }, { type: 'expense' }, { type: 'transfer' }] as const) expect(ask([salary('2026-12-24', over)], '2026-12-26')).toBeNull()
  })

  it('asks about the first one that has no answer yet, and about those of one day together', () => {
    const txs = [salary('2026-12-28'), salary('2026-12-24'), salary('2026-12-24', { id: 'allowance' })]
    expect(ask(txs, '2026-12-28')).toMatchObject({ date: '2026-12-24', ids: ['in 2026-12-24', 'allowance'] })
    expect(ask(txs, '2026-12-28', { answered: ['in 2026-12-24', 'allowance'] })).toMatchObject({ date: '2026-12-28' })
    expect(ask(txs, '2026-12-28', { answered: ['allowance', 'in 2026-12-28', 'in 2026-12-24'] })).toBeNull()
    // One that came in later that day is another income.
    expect(ask(txs, '2026-12-28', { answered: ['in 2026-12-24'] })).toMatchObject({ date: '2026-12-24', ids: ['allowance'] })
  })

  it('reads the answers once, however many incomes there are: a crafted backup can have any number of both', () => {
    let reads = 0
    const answered = new Proxy(Array.from({ length: 1_000 }, (_, i) => `old ${i}`), { get: (list, key) => (reads++, Reflect.get(list, key)) })
    expect(ask(Array.from({ length: 1_000 }, (_, i) => salary('2026-12-24', { id: `in ${i}` })), '2026-12-24', { answered })?.ids).toHaveLength(1_000)
    expect(reads).toBeLessThan(5_000)
  })

  it('does not ask again once the period has moved, also not about an earlier or later one', () => {
    const txs = [salary('2026-12-24'), salary('2026-12-28')]
    for (const start of ['2026-12-24', '2026-12-28']) expect(ask(txs, '2026-12-29', { rule: { ...LAST_DAY, overrides: { '2026-12': start } } }), start).toBeNull()
  })

  it('only offers a date that the start can be moved to, whatever the payday is', () => {
    let asked = 0
    for (const weekend of ['none', 'before', 'after'] satisfies WeekendRule[]) {
      for (let day = 1; day <= 31; day++) {
        for (const shift of [undefined, -7, -2, 3, 7]) {
          const plain: PeriodConfig = { day, weekend }
          const overrides = shift === undefined ? undefined : { '2027-02': addDays(overrideRange('2027-02', plain).min, 7 + shift) }
          const rule = { ...plain, overrides }
          const next = monthPeriodByKey('2027-02', rule)
          const today = addDays(next.start, -1)
          for (const date of eachDay(addDays(today, -12), today)) {
            const question = ask([salary(date)], today, { rule })
            const { min, max } = overrideRange('2027-02', rule)
            expect(question?.date, JSON.stringify({ rule, date })).toBe(date >= addDays(next.start, -7) && date >= min ? date : undefined)
            if (!question) continue
            asked++
            expect(date <= max && question.period === '2027-02').toBe(true)
            // The new period starts that day, and today is in it.
            expect(monthPeriodOf(today, { ...rule, overrides: { ...overrides, [question.period]: date } })).toMatchObject({ key: '2027-02', start: date })
          }
        }
      }
    }
    expect(asked).toBeGreaterThan(2_000)
  })
})
