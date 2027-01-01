import { describe, expect, it } from 'vitest'
import type { Transaction, Wallet } from '../../db/types'
import { eachDay } from '../../lib/dates'
import { filterFromParams, filterTransactions, groupByDay } from '../../lib/filter'
import { summarizeRange } from '../../lib/periodSummary'
import { cumulativeExpense, dailyFlows, expenseByCategory, flowTotals, foldCategories, OTHER_SLICE, sumFlows } from '../../lib/stats'
import { categoryDrillPath } from './drill'

const tx = (over: Partial<Transaction>): Transaction => ({
  id: Math.random().toString(),
  type: 'expense',
  amount: 0,
  walletId: 'krom',
  date: '2026-12-01',
  time: '12:00',
  note: '',
  createdAt: 0,
  updatedAt: 0,
  ...over,
})

const period = { key: '2026-11', start: '2026-11-30', end: '2026-12-30' }
const wallets: Wallet[] = ['krom', 'cash'].map((id) => ({
  id,
  name: id,
  type: 'cash',
  icon: 'Wallet',
  color: '#000000',
  initialBalance: 5_000_000,
  initialDate: '2026-01-01',
  includeInTotal: true,
  archived: false,
  order: 0,
  createdAt: 0,
}))

// Mirrors the reported case: Statistik showed Subscription Rp 406.388 while Riwayat
// (opened from it) showed Rp 408.000, because the drill-down hid the refund.
const txs = [
  tx({ amount: 408_000, categoryId: 'subs' }),
  tx({ type: 'refund', amount: 1_612, categoryId: 'subs', date: '2026-12-05' }),
  tx({ amount: 522_893, categoryId: 'food', walletId: 'cash' }),
  tx({ type: 'refund', amount: 30_000, categoryId: 'food', date: '2026-12-02' }),
  tx({ type: 'refund', amount: 90_000, categoryId: 'hangout', date: '2026-12-03' }), // more refund than spending
  tx({ amount: 20_000, categoryId: 'hangout', date: '2026-12-04' }),
  tx({ amount: 55_000, categoryId: 'laundry', date: '2026-12-04' }),
  tx({ amount: 44_500, categoryId: 'bath', date: '2026-12-06' }),
  tx({ amount: 12_000, categoryId: 'misc', date: '2026-12-07' }),
  tx({ amount: 9_000, categoryId: 'misc2', date: '2026-12-07' }),
  tx({ amount: 7_000, categoryId: 'misc3', date: '2026-12-08' }),
  tx({ type: 'income', amount: 6_000_000, categoryId: 'salary', date: '2026-11-30' }),
  tx({ type: 'transfer', amount: 100_000, toWalletId: 'cash', date: '2026-12-02' }),
  tx({ type: 'adjustment', amount: -5_000, date: '2026-12-02' }),
  tx({ amount: 999_000, categoryId: 'subs', date: '2026-12-31' }), // next period
]

/** What Riwayat shows for a Statistik link: same parsing, filtering and totals as HistoryPage. */
function riwayatFor(path: string | null, today: string) {
  const filter = filterFromParams(new URLSearchParams(path!.split('?')[1]))
  return sumFlows(filterTransactions(txs, filter, () => undefined), today)
}

/** The period is over, so everything in it counts. */
const over = '2026-12-31'

describe('Statistik and Riwayat always show the same number', () => {
  it('a category drill-down includes its refunds (the reported Subscription case)', () => {
    const subs = expenseByCategory(txs, period, over).find((r) => r.categoryId === 'subs')
    expect(subs?.amount).toBe(406_388)
    expect(riwayatFor(categoryDrillPath(period, ['subs']), over).expense).toBe(406_388)
  })

  it('the folded "Lainnya" slice opens only the categories it holds', () => {
    const rows = expenseByCategory(txs, period, over)
    const slices = foldCategories(rows, 5)
    const other = slices.find((s) => s.categoryId === OTHER_SLICE)
    const shown = new Set(slices.map((s) => s.categoryId))
    const ids = rows.filter((r) => !shown.has(r.categoryId)).map((r) => r.categoryId)
    expect(other).toBeDefined()
    expect(riwayatFor(categoryDrillPath(period, ids), over).expense).toBe(other?.amount)
  })
})

describe('what Riwayat cannot show exactly has no link', () => {
  it('such as expenses without a category, alone or in a slice with others', () => {
    for (const ids of [[''], ['food', ''], ['a,b'], ['food', 'a,b']]) expect(categoryDrillPath(period, ids), `${ids}`).toBeNull()
    expect(categoryDrillPath(period, ['food', 'subs'], 'krom')).toBe('/riwayat?from=2026-11-30&to=2026-12-30&cat=food%2Csubs&wallet=krom')
  })
})

// On the earlier days part of the transactions is still "Terjadwal".
describe.each([over, '2026-12-04', '2026-12-02', '2026-11-30'])('Statistik and Riwayat agree on %s', (today) => {
  it('for every category, with and without a wallet filter', () => {
    for (const walletId of [undefined, 'krom', 'cash']) {
      for (const row of expenseByCategory(txs, period, today, { walletId })) {
        expect(riwayatFor(categoryDrillPath(period, [row.categoryId], walletId), today).expense, `${row.categoryId} @ ${walletId}`).toBe(row.amount)
      }
    }
  })

  it('on the total, where a refund larger than its category never lowers other categories', () => {
    const total = flowTotals(txs, period, today).expense
    expect(total).toBe(expenseByCategory(txs, period, today).reduce((s, r) => s + r.amount, 0))
    expect(summarizeRange(wallets, txs, period, today).expense).toBe(total) // Riwayat card
    expect(riwayatFor(categoryDrillPath(period, []), today).expense).toBe(total) // Riwayat list
    expect(cumulativeExpense(txs, eachDay(period.start, period.end), today).at(-1)).toBe(total) // Statistik line
  })

  it('for each day: Statistik equals the Riwayat subtotal of that day', () => {
    const inPeriod = txs.filter((t) => t.date >= period.start && t.date <= period.end).sort((a, b) => b.date.localeCompare(a.date))
    const subtotals = new Map(groupByDay(inPeriod, today).map((g) => [g.date, g]))
    for (const day of dailyFlows(txs, eachDay(period.start, period.end), today)) {
      expect(subtotals.get(day.date)?.expense ?? 0, day.date).toBe(day.expense)
      expect(subtotals.get(day.date)?.income ?? 0, day.date).toBe(day.income)
    }
  })
})
