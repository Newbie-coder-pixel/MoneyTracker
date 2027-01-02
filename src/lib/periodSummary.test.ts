import { describe, expect, it } from 'vitest'
import type { Transaction, Wallet } from '../db/types'
import { computeBalances, totalBalance } from './balance'
import { balanceAsOf, summarizeRange } from './periodSummary'

type W = Pick<Wallet, 'id' | 'type' | 'initialBalance' | 'initialDate' | 'includeInTotal' | 'archived'>
type T = Pick<Transaction, 'type' | 'amount' | 'walletId' | 'toWalletId' | 'date'>

const wallet = (id: string, initialBalance: number, initialDate = '2026-10-01', extra: Partial<W> = {}): W => ({
  id,
  type: 'bank',
  initialBalance,
  initialDate,
  includeInTotal: true,
  archived: false,
  ...extra,
})

const december = { start: '2026-11-30', end: '2026-12-29' }
/** The period is over, unless a test is about the future. */
const today = '2026-12-29'

describe('summarizeRange', () => {
  it('carries the previous period’s money over as the opening balance, not as income', () => {
    const wallets = [wallet('bank', 1_000_000)]
    const txs: T[] = [
      { type: 'income', amount: 5_000_000, walletId: 'bank', date: '2026-10-30' },
      { type: 'expense', amount: 4_000_000, walletId: 'bank', date: '2026-11-15' },
      { type: 'income', amount: 5_500_000, walletId: 'bank', date: '2026-11-30' },
      { type: 'expense', amount: 500_000, walletId: 'bank', date: '2026-12-01' },
    ]
    expect(summarizeRange(wallets, txs, december, today)).toEqual({
      opening: 2_000_000, // 1.000.000 + 5.000.000 − 4.000.000
      income: 5_500_000,
      expense: 500_000,
      people: 0,
      other: 0,
      closing: 7_000_000,
    })
  })

  it('always adds up: opening + income − expense + other = closing', () => {
    const wallets = [wallet('bank', 1_000_000), wallet('cash', 100_000), wallet('new', 300_000, '2026-12-05')]
    const txs: T[] = [
      { type: 'transfer', amount: 200_000, walletId: 'bank', toWalletId: 'cash', date: '2026-12-02' },
      { type: 'adjustment', amount: -15_000, walletId: 'cash', date: '2026-12-03' },
      { type: 'expense', amount: 50_000, walletId: 'cash', date: '2026-12-04' },
      { type: 'refund', amount: 20_000, walletId: 'cash', date: '2026-12-06' },
    ]
    const s = summarizeRange(wallets, txs, december, today)
    expect(s.opening).toBe(1_100_000)
    expect(s.expense).toBe(30_000)
    // Internal transfer nets to 0; the adjustment and the new wallet's opening balance land in "other".
    expect(s.other).toBe(-15_000 + 300_000)
    expect(s.opening + s.income - s.expense + s.other).toBe(s.closing)
  })

  it('closes the current period on the same number as Saldo total on Beranda', () => {
    const wallets = [wallet('bank', 2_000_000), wallet('card', 0, '2026-10-01', { type: 'credit' }), wallet('old', 0, '2026-10-01', { archived: true })]
    const txs: T[] = [
      { type: 'expense', amount: 750_000, walletId: 'card', date: '2026-12-01' },
      { type: 'income', amount: 400_000, walletId: 'bank', date: '2026-12-01' },
    ]
    const beranda = totalBalance(wallets, computeBalances(wallets, txs, today))
    expect(summarizeRange(wallets, txs, december, today).closing).toBe(beranda)
    expect(beranda).toBe(1_650_000) // credit-card debt lowers the total, as on Beranda
  })

  it('narrows to one wallet, counting transfers in and out as "other"', () => {
    const wallets = [wallet('bank', 1_000_000), wallet('cash', 0)]
    const txs: T[] = [
      { type: 'transfer', amount: 100_000, walletId: 'bank', toWalletId: 'cash', date: '2026-12-01' },
      { type: 'expense', amount: 40_000, walletId: 'cash', date: '2026-12-02' },
    ]
    expect(summarizeRange(wallets, txs, december, today, 'cash')).toEqual({ opening: 0, income: 0, expense: 40_000, people: 0, other: 100_000, closing: 60_000 })
  })

  it('ignores wallets excluded from the total unless filtered to them', () => {
    const wallets = [wallet('bank', 1_000_000), wallet('savings', 9_000_000, '2026-10-01', { includeInTotal: false })]
    expect(summarizeRange(wallets, [], december, today).closing).toBe(1_000_000)
    expect(summarizeRange(wallets, [], december, today, 'savings').closing).toBe(9_000_000)
  })
})

describe('a transaction dated after today ("Terjadwal")', () => {
  const wallets = [wallet('bank', 1_000_000), wallet('cash', 100_000)]
  const txs: T[] = [
    { type: 'expense', amount: 50_000, walletId: 'bank', date: '2026-12-02' },
    { type: 'expense', amount: 400_000, walletId: 'bank', date: '2026-12-20' },
    { type: 'income', amount: 900_000, walletId: 'bank', date: '2026-12-20' },
    { type: 'transfer', amount: 300_000, walletId: 'bank', toWalletId: 'cash', date: '2026-12-20' },
    { type: 'adjustment', amount: -10_000, walletId: 'cash', date: '2026-12-20' },
  ]

  it('changes nothing on the card until its date arrives', () => {
    expect(summarizeRange(wallets, txs, december, '2026-12-19')).toEqual({ opening: 1_100_000, income: 0, expense: 50_000, people: 0, other: 0, closing: 1_050_000 })
    expect(summarizeRange(wallets, txs, december, '2026-12-20')).toEqual({ opening: 1_100_000, income: 900_000, expense: 450_000, people: 0, other: -10_000, closing: 1_540_000 })
    expect(summarizeRange(wallets, txs, december, '2026-12-19', 'cash')).toEqual({ opening: 100_000, income: 0, expense: 0, people: 0, other: 0, closing: 100_000 })
    expect(summarizeRange(wallets, txs, december, '2026-12-20', 'cash')).toEqual({ opening: 100_000, income: 0, expense: 0, people: 0, other: 290_000, closing: 390_000 })
  })

  it('keeps the card adding up and closing on the Saldo total of Beranda, whatever today is', () => {
    const january = { start: '2026-12-30', end: '2027-01-29' }
    for (const day of ['2026-12-01', '2026-12-02', '2026-12-19', '2026-12-20', '2026-12-29']) {
      const beranda = totalBalance(wallets, computeBalances(wallets, txs, day))
      for (const range of [december, january]) {
        const s = summarizeRange(wallets, txs, range, day)
        expect(s.opening + s.income - s.expense + s.other, day).toBe(s.closing)
        expect(s.closing, day).toBe(beranda)
      }
    }
  })
})

describe('with people (FR-11.7)', () => {
  const person = (id: string, initialBalance = 0) => wallet(id, initialBalance, initialBalance ? '2026-10-01' : '2000-01-01', { type: 'person', includeInTotal: false })
  const wallets = [wallet('bca', 1_000_000), wallet('savings', 500_000, '2026-10-01', { includeInTotal: false }), person('riski'), person('dina', -70_000)]
  const transfer = (amount: number, walletId: string, toWalletId: string): T => ({ type: 'transfer', amount, walletId, toWalletId, date: '2026-12-05' })
  const flow = (type: T['type'], amount: number, walletId: string): T => ({ type, amount, walletId, date: '2026-12-05' })
  const of = (txs: T[], walletId?: string) => summarizeRange(wallets, txs, december, today, walletId)
  const example = [transfer(300_000, 'bca', 'riski'), transfer(100_000, 'riski', 'bca'), flow('expense', 50_000, 'dina'), flow('expense', 200_000, 'riski')]

  it('has a line for what they did to the money, so that nothing of it is "other" (example of the user)', () => {
    expect(of(example)).toEqual({ opening: 1_000_000, income: 0, expense: 250_000, people: 50_000, other: 0, closing: 800_000 })
    // For one wallet of the user it is what went to and came from them, and the expense is not of that wallet.
    expect(of(example, 'bca')).toEqual({ opening: 1_000_000, income: 0, expense: 0, people: -200_000, other: 0, closing: 800_000 })
  })

  it('has someone letting the user off in the income, although no money comes in', () => {
    expect(of([flow('income', 70_000, 'dina')])).toEqual({ opening: 1_000_000, income: 70_000, expense: 0, people: -70_000, other: 0, closing: 1_000_000 })
  })

  it('does not count what never touches the total: between two of them, or with a wallet that is not in it', () => {
    for (const txs of [[transfer(40_000, 'riski', 'dina')], [transfer(40_000, 'savings', 'riski')], [transfer(40_000, 'dina', 'savings')]]) {
      expect(of(txs)).toEqual({ opening: 1_000_000, income: 0, expense: 0, people: 0, other: 0, closing: 1_000_000 })
    }
    expect(of([transfer(40_000, 'savings', 'riski')], 'savings')).toMatchObject({ people: -40_000, other: 0, closing: 460_000 })
  })

  it('leaves every other cause where it was', () => {
    const others = [transfer(25_000, 'bca', 'savings'), flow('adjustment', -5_000, 'bca')]
    expect(of([...example, ...others])).toMatchObject({ people: 50_000, other: -30_000, closing: 770_000 })
    expect(of(others)).toMatchObject({ people: 0, other: -30_000 })
  })

  it('counts from its own day on, and not for a wallet that has it in its opening balance', () => {
    expect(summarizeRange(wallets, example, december, '2026-12-04')).toMatchObject({ expense: 0, people: 0, other: 0, closing: 1_000_000 })
    const later = wallets.map((w) => (w.id === 'bca' ? { ...w, initialDate: '2026-12-06' } : w))
    expect(summarizeRange(later, example, december, today)).toEqual({ opening: 0, income: 0, expense: 250_000, people: 250_000, other: 1_000_000, closing: 1_000_000 })
  })

  it('is the balance of a person when that is the wallet', () => {
    expect(of(example, 'riski')).toEqual({ opening: 0, income: 0, expense: 200_000, people: 200_000, other: 0, closing: 0 })
    expect(of(example, 'dina')).toEqual({ opening: -70_000, income: 0, expense: 50_000, people: 0, other: 0, closing: -120_000 })
  })
})

describe('balanceAsOf', () => {
  it('leaves out wallets that did not exist yet and transactions after the date', () => {
    const wallets = [wallet('bank', 1_000_000, '2026-12-10')]
    const txs: T[] = [{ type: 'income', amount: 50_000, walletId: 'bank', date: '2026-12-11' }]
    expect(balanceAsOf(wallets, txs, '2026-12-09', today)).toBe(0)
    expect(balanceAsOf(wallets, txs, '2026-12-10', today)).toBe(1_000_000)
    expect(balanceAsOf(wallets, txs, '2026-12-11', today)).toBe(1_050_000)
  })
})
