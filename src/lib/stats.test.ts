import { describe, expect, it } from 'vitest'
import type { Transaction } from '../db/types'
import { weekPeriodOf } from './period'
import { cumulativeExpense, dailyFlows, expenseByCategory, flowTotals, incomeByCategory, percentOf, percentText, spentByCategory, sumFlows } from './stats'
import { eachDay } from './dates'

const tx = (over: Partial<Transaction>): Transaction => ({
  id: Math.random().toString(),
  type: 'expense',
  amount: 0,
  walletId: 'cash',
  date: '2026-09-29',
  time: '12:00',
  note: '',
  createdAt: 0,
  updatedAt: 0,
  ...over,
})

const week = weekPeriodOf('2026-09-29') // 28 Sep – 4 Oct
/** The week is over, unless a test is about the future. */
const today = '2026-10-04'

describe('expenseByCategory', () => {
  it('excludes transfers and adjustments', () => {
    const rows = expenseByCategory(
      [
        tx({ amount: 25_000, categoryId: 'food' }),
        tx({ type: 'transfer', amount: 100_000, toWalletId: 'gopay' }),
        tx({ type: 'adjustment', amount: -50_000 }),
      ],
      week,
      today,
    )
    expect(rows).toEqual([{ categoryId: 'food', amount: 25_000 }])
  })

  it('subtracts refunds from their category, never below 0', () => {
    const rows = expenseByCategory(
      [
        tx({ amount: 200_000, categoryId: 'shop' }),
        tx({ type: 'refund', amount: 50_000, categoryId: 'shop' }),
        tx({ type: 'refund', amount: 30_000, categoryId: 'food' }), // refund with no expense this period
      ],
      week,
      today,
    )
    expect(rows).toEqual([{ categoryId: 'shop', amount: 150_000 }])
  })

  it('filters by wallet and period', () => {
    const txs = [
      tx({ amount: 10_000, categoryId: 'food', walletId: 'gopay' }),
      tx({ amount: 20_000, categoryId: 'food' }),
      tx({ amount: 99_000, categoryId: 'food', date: '2026-09-27' }), // previous week
    ]
    expect(expenseByCategory(txs, week, today, { walletId: 'gopay' })).toEqual([{ categoryId: 'food', amount: 10_000 }])
    expect(flowTotals(txs, week, today).expense).toBe(30_000)
  })
})

describe('dailyFlows (acceptance: weekly bars sum to the week history)', () => {
  it('produces one entry per day Mon–Sun', () => {
    const txs = [
      tx({ amount: 65_000, categoryId: 'food', date: '2026-09-28' }),
      tx({ amount: 45_000, categoryId: 'food', date: '2026-09-29' }),
      tx({ type: 'income', amount: 6_500_000, categoryId: 'salary', date: '2026-09-29' }),
    ]
    const days = dailyFlows(txs, eachDay(week.start, week.end), today)
    expect(days).toHaveLength(7)
    expect(days[0]).toEqual({ date: '2026-09-28', expense: 65_000, income: 0 })
    expect(days[1].income).toBe(6_500_000)
    expect(days.reduce((s, d) => s + d.expense, 0)).toBe(flowTotals(txs, week, today).expense)
  })
})

describe('cumulativeExpense', () => {
  it('runs a total that ends on the period total, even when a refund comes days after its purchase', () => {
    const txs = [
      tx({ amount: 100_000, categoryId: 'shop', date: '2026-09-28' }),
      tx({ amount: 40_000, categoryId: 'food', date: '2026-09-29' }),
      tx({ type: 'refund', amount: 60_000, categoryId: 'shop', date: '2026-09-30' }),
      tx({ type: 'refund', amount: 90_000, categoryId: 'food', date: '2026-10-01' }), // bigger than food's spending
    ]
    const cum = cumulativeExpense(txs, eachDay(week.start, week.end), today)
    expect(cum.slice(0, 4)).toEqual([100_000, 140_000, 80_000, 40_000])
    expect(cum.at(-1)).toBe(flowTotals(txs, week, today).expense)
  })
})

describe('a transaction dated after today ("Terjadwal")', () => {
  const txs = [
    tx({ amount: 25_000, categoryId: 'food', date: '2026-09-29' }),
    tx({ amount: 400_000, categoryId: 'food', date: '2026-10-01' }),
    tx({ type: 'refund', amount: 5_000, categoryId: 'food', date: '2026-10-01' }),
    tx({ type: 'income', amount: 900_000, categoryId: 'salary', date: '2026-10-01' }),
  ]
  const days = eachDay(week.start, week.end)

  it('counts nowhere before its date', () => {
    const before = '2026-09-30'
    expect(sumFlows(txs, before)).toEqual({ income: 0, expense: 25_000 })
    expect(flowTotals(txs, week, before)).toEqual({ income: 0, expense: 25_000 })
    expect(expenseByCategory(txs, week, before)).toEqual([{ categoryId: 'food', amount: 25_000 }])
    expect(incomeByCategory(txs, week, before)).toEqual([])
    expect(spentByCategory(txs, week, before).get('food')).toBe(25_000)
    expect(dailyFlows(txs, days, before).map((d) => [d.expense, d.income])).toEqual([[0, 0], [25_000, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0]])
    expect(cumulativeExpense(txs, days, before)).toEqual([0, 25_000, 25_000, 25_000, 25_000, 25_000, 25_000])
  })

  it('counts everywhere from that day on', () => {
    const arrived = '2026-10-01'
    expect(sumFlows(txs, arrived)).toEqual({ income: 900_000, expense: 420_000 })
    expect(flowTotals(txs, week, arrived)).toEqual({ income: 900_000, expense: 420_000 })
    expect(expenseByCategory(txs, week, arrived)).toEqual([{ categoryId: 'food', amount: 420_000 }])
    expect(incomeByCategory(txs, week, arrived)).toEqual([{ categoryId: 'salary', amount: 900_000 }])
    expect(spentByCategory(txs, week, arrived).get('food')).toBe(420_000)
    expect(dailyFlows(txs, days, arrived)[3]).toEqual({ date: '2026-10-01', expense: 395_000, income: 900_000 })
    expect(cumulativeExpense(txs, days, arrived)).toEqual([0, 25_000, 25_000, 420_000, 420_000, 420_000, 420_000])
  })
})

describe('elapsedDays / peakDay / foldCategories', () => {
  it('counts elapsed days in the current period', async () => {
    const { elapsedDays } = await import('./stats')
    expect(elapsedDays(week, '2026-09-30')).toBe(3)
    expect(elapsedDays(week, '2026-10-10')).toBe(7)
    expect(elapsedDays(week, '2026-09-01')).toBe(0)
  })

  it('finds the peak day', async () => {
    const { peakDay } = await import('./stats')
    expect(peakDay([{ date: 'a', expense: 5 }, { date: 'b', expense: 9 }])).toEqual({ date: 'b', expense: 9 })
    expect(peakDay([{ date: 'a', expense: 0 }])).toBeNull()
  })

  it('folds the tail into Lainnya', async () => {
    const { foldCategories, OTHER_SLICE } = await import('./stats')
    const rows = [5, 4, 3, 2, 1].map((amount, i) => ({ categoryId: String(i), amount }))
    expect(foldCategories(rows, 3)).toEqual([...rows.slice(0, 3), { categoryId: OTHER_SLICE, amount: 3 }])
    expect(foldCategories(rows.slice(0, 4), 3)).toHaveLength(4) // folding a single row gains nothing
  })
})

describe('percentText', () => {
  it('never says 0% of something that is there', () => {
    const share = (amount: number, total: number) => percentText(percentOf(amount, total), amount)
    expect(share(2_500, 736_500)).toBe('<1%')
    expect(share(1, 1_000_000_000)).toBe('<1%')
    expect(share(5, 1_000)).toBe('1%') // 0,5% rounds up
    expect(share(34_000, 736_500)).toBe('5%')
    expect(share(700_000, 700_000)).toBe('100%')
    expect(share(0, 700_000)).toBe('0%')
  })
})
