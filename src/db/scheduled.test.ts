import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computeBalances, totalBalance } from '../lib/balance'
import { eachDay } from '../lib/dates'
import { compareNewestFirst, filterTransactions, groupByDay } from '../lib/filter'
import { monthPeriodOf } from '../lib/period'
import { summarizeRange } from '../lib/periodSummary'
import { cumulativeExpense, expenseByCategory, flowTotals, sumFlows } from '../lib/stats'
import { budgetsWithSpend, checkBudgets } from './budgets'
import { db } from './schema'
import { CASH_WALLET_ID, ensureSeeded } from './seed'
import { saveTransaction, type TransactionDraft } from './transactions'
import { TOTAL_BUDGET_ID } from './types'

// Only the date is faked: IndexedDB needs its timers.
const setNow = (moment: string) => vi.setSystemTime(new Date(moment))

const period = monthPeriodOf('2026-10-19', 1)
const save = (draft: Partial<TransactionDraft>) =>
  saveTransaction({ type: 'expense', amount: 0, categoryId: 'cat-food', walletId: CASH_WALLET_ID, date: '2026-10-19', time: '12:00', note: 'Makan siang', ...draft })
const budget = (id: string, categoryId: string, amount: number) =>
  db.budgets.add({ id, categoryId, period: period.key, amount, autoRepeat: true, alerted80: false, alerted100: false })

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  setNow('2026-10-19T10:00:00')
  await Promise.all(db.tables.map((t) => t.clear()))
  await ensureSeeded()
  await db.wallets.update(CASH_WALLET_ID, { initialBalance: 1_000_000, initialDate: '2026-01-01' })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('a "Terjadwal" transaction (FR-1.10)', () => {
  it('uses up a budget, and alerts, on its own date and not when it is entered', async () => {
    await budget('b', 'cat-food', 100_000)
    expect((await save({ amount: 90_000, date: '2026-10-20' })).alerts).toEqual([])
    expect((await budgetsWithSpend(period, '2026-10-19'))[0].spent).toBe(0)
    expect(await db.budgets.get('b')).toMatchObject({ alerted80: false })
    expect(await db.reminders.count()).toBe(0)

    // What the day watch does at midnight.
    setNow('2026-10-20T00:00:30')
    expect((await checkBudgets(['2026-10-20'])).map((a) => a.threshold)).toEqual([80])
    expect((await budgetsWithSpend(period, '2026-10-20'))[0].spent).toBe(90_000)
  })

  /** The totals of each screen, computed the way that screen does it. */
  async function screens(today: string) {
    const [wallets, txs] = await Promise.all([db.wallets.toArray(), db.transactions.toArray()])
    const listed = filterTransactions(txs, { from: period.start, to: period.end }, () => undefined).sort(compareNewestFirst)
    const card = summarizeRange(wallets, txs, period, today)
    const budgets = new Map((await budgetsWithSpend(period, today)).map((r) => [r.budget.id, r.spent]))
    return {
      beranda: { ...flowTotals(txs, period, today), balance: totalBalance(wallets, computeBalances(wallets, txs, today)) },
      riwayatCard: { income: card.income, expense: card.expense, balance: card.closing },
      riwayatCardAddsUp: card.opening + card.income - card.expense + card.other === card.closing,
      riwayatList: sumFlows(listed, today),
      riwayatDays: groupByDay(listed, today).reduce((sum, day) => sum + day.expense, 0),
      statistik: { ...flowTotals(txs, period, today), balance: card.closing },
      statistikCategories: expenseByCategory(txs, period, today).reduce((sum, row) => sum + row.amount, 0),
      statistikLine: cumulativeExpense(txs, eachDay(period.start, period.end), today).at(-1),
      budgetTotal: budgets.get('total'),
      budgetFood: budgets.get('food'),
      rows: listed.length,
    }
  }

  it('leaves Beranda, Riwayat, Statistik and Budget on the same totals, and moves them all when its date arrives', async () => {
    await budget('total', TOTAL_BUDGET_ID, 2_000_000)
    await budget('food', 'cat-food', 1_000_000)
    await save({ amount: 100_000 })
    await save({ amount: 250_000, date: '2026-10-20' })
    await save({ type: 'income', amount: 400_000, categoryId: 'cat-salary', date: '2026-10-20' })

    const before = { income: 0, expense: 100_000 }
    expect(await screens('2026-10-19')).toEqual({
      beranda: { ...before, balance: 900_000 },
      riwayatCard: { ...before, balance: 900_000 },
      riwayatCardAddsUp: true,
      riwayatList: before,
      riwayatDays: 100_000,
      statistik: { ...before, balance: 900_000 },
      statistikCategories: 100_000,
      statistikLine: 100_000,
      budgetTotal: 100_000,
      budgetFood: 100_000,
      rows: 3, // still listed in Riwayat
    })

    const after = { income: 400_000, expense: 350_000 }
    expect(await screens('2026-10-20')).toEqual({
      beranda: { ...after, balance: 1_050_000 },
      riwayatCard: { ...after, balance: 1_050_000 },
      riwayatCardAddsUp: true,
      riwayatList: after,
      riwayatDays: 350_000,
      statistik: { ...after, balance: 1_050_000 },
      statistikCategories: 350_000,
      statistikLine: 350_000,
      budgetTotal: 350_000,
      budgetFood: 350_000,
      rows: 3,
    })
  })
})
