import { describe, expect, it } from 'vitest'
import type { Transaction, Wallet } from '../db/types'
import { adjustmentFor, balanceWarnings, computeBalances, totalBalance, totalCreditDebt } from './balance'

const wallet = (id: string, over: Partial<Wallet> = {}): Wallet => ({
  id,
  name: id,
  type: 'cash',
  color: '',
  icon: '',
  initialBalance: 0,
  initialDate: '2026-01-01',
  includeInTotal: true,
  archived: false,
  order: 0,
  createdAt: 0,
  ...over,
})

let seq = 0
const tx = (over: Partial<Transaction>): Transaction => ({
  id: String(++seq),
  type: 'expense',
  amount: 0,
  walletId: 'cash',
  date: '2026-09-01',
  time: '12:00',
  note: '',
  createdAt: 0,
  updatedAt: 0,
  ...over,
})

/** Later than every transaction below, unless a test is about the future. */
const today = '2026-09-30'

describe('computeBalances', () => {
  const wallets = [
    wallet('cash', { initialBalance: 350_000 }),
    wallet('bca', { type: 'bank', initialBalance: 3_780_000 }),
    wallet('gopay', { type: 'ewallet', initialBalance: 120_000 }),
  ]

  it('applies income, expense, refund and adjustment', () => {
    const txs = [
      tx({ type: 'expense', amount: 25_000 }),
      tx({ type: 'income', amount: 100_000 }),
      tx({ type: 'refund', amount: 5_000, categoryId: 'food' }),
      tx({ type: 'adjustment', amount: -30_000 }),
    ]
    const balances = computeBalances(wallets, txs, today)
    expect(balances.get('cash')).toBe(350_000 - 25_000 + 100_000 + 5_000 - 30_000)
  })

  it('moves transfers between wallets without changing the total (acceptance: GoPay ← BCA)', () => {
    const txs = [tx({ type: 'transfer', amount: 100_000, walletId: 'bca', toWalletId: 'gopay' })]
    const balances = computeBalances(wallets, txs, today)
    expect(balances.get('bca')).toBe(3_680_000)
    expect(balances.get('gopay')).toBe(220_000)
    expect(totalBalance(wallets, balances)).toBe(350_000 + 3_780_000 + 120_000)
  })

  it('ignores transactions before the wallet initial date', () => {
    const w = [wallet('cash', { initialBalance: 50_000, initialDate: '2026-09-10' })]
    const balances = computeBalances(w, [tx({ amount: 10_000, date: '2026-09-09' }), tx({ amount: 1_000, date: '2026-09-10' })], today)
    expect(balances.get('cash')).toBe(49_000)
  })

  it('allows negative balances (FR-3.9)', () => {
    expect(computeBalances([wallet('cash')], [tx({ amount: 20_000 })], today).get('cash')).toBe(-20_000)
  })

  it('counts a "Terjadwal" transaction only from its own date, on both sides of a transfer', () => {
    const txs = [
      tx({ amount: 50_000, date: '2026-10-05' }),
      tx({ type: 'income', amount: 900_000, date: '2026-10-05' }),
      tx({ type: 'adjustment', amount: -1_000, date: '2026-10-05' }),
      tx({ type: 'transfer', amount: 100_000, walletId: 'bca', toWalletId: 'gopay', date: '2026-10-05' }),
    ]
    expect([...computeBalances(wallets, txs, '2026-10-04').values()]).toEqual([350_000, 3_780_000, 120_000])
    expect([...computeBalances(wallets, txs, '2026-10-05').values()]).toEqual([1_199_000, 3_680_000, 220_000])
  })
})

describe('credit cards (acceptance: Rp 500.000 purchase then payment)', () => {
  const wallets = [wallet('bca', { type: 'bank', initialBalance: 1_000_000 }), wallet('cc', { type: 'credit' })]

  it('purchase creates debt, payment clears it', () => {
    const purchase = tx({ type: 'expense', amount: 500_000, walletId: 'cc', categoryId: 'shop' })
    let balances = computeBalances(wallets, [purchase], today)
    expect(balances.get('cc')).toBe(-500_000)
    expect(totalCreditDebt(wallets, balances)).toBe(500_000)
    expect(totalBalance(wallets, balances)).toBe(500_000)

    const payment = tx({ type: 'transfer', amount: 500_000, walletId: 'bca', toWalletId: 'cc' })
    balances = computeBalances(wallets, [purchase, payment], today)
    expect(balances.get('cc')).toBe(0)
    expect(totalCreditDebt(wallets, balances)).toBe(0)
  })
})

describe('totalBalance', () => {
  it('skips archived and excluded wallets', () => {
    const wallets = [
      wallet('a', { initialBalance: 100 }),
      wallet('b', { initialBalance: 50, includeInTotal: false }),
      wallet('c', { initialBalance: 25, archived: true }),
    ]
    expect(totalBalance(wallets, computeBalances(wallets, [], today))).toBe(100)
  })
})

describe('adjustmentFor', () => {
  it('is the signed difference', () => {
    expect(adjustmentFor(350_000, 320_000)).toBe(-30_000)
    expect(adjustmentFor(-10, 0)).toBe(10)
  })
})

describe('balanceWarnings', () => {
  const wallets = [
    wallet('cash'),
    wallet('bca', { type: 'bank' }),
    wallet('gopay', { type: 'ewallet' }),
    wallet('cc', { type: 'credit' }),
    wallet('old', { type: 'bank', archived: true }),
  ]
  /** Warnings as [wallet, balance after saving], given today's balances (0 when left out). */
  const warn = (balances: Record<string, number>, original: Transaction[], next: Transaction[], kind = 'negative') =>
    balanceWarnings(wallets, new Map(wallets.map((w) => [w.id, balances[w.id] ?? 0])), original, next, today)
      .filter((w) => w.kind === kind)
      .map((w) => [w.wallet.id, w.balance])

  describe('a non-credit wallet that goes below 0 (FR-3.9)', () => {
    it('is named for a new expense, transfer or admin fee, but not for money coming in', () => {
      expect(warn({ cash: 10_000 }, [], [tx({ amount: 30_000 })])).toEqual([['cash', -20_000]])
      expect(warn({ cash: 30_000 }, [], [tx({ amount: 30_000 })])).toEqual([])
      expect(warn({ bca: 100_000 }, [], [tx({ type: 'transfer', amount: 100_000, walletId: 'bca', toWalletId: 'cash' }), tx({ amount: 2_500, walletId: 'bca' })])).toEqual([['bca', -2_500]])
      expect(warn({ cash: -500_000 }, [], [tx({ type: 'income', amount: 100_000 })])).toEqual([])
      expect(warn({ cash: -500_000, bca: 200_000 }, [], [tx({ type: 'transfer', amount: 100_000, walletId: 'bca', toWalletId: 'cash' })])).toEqual([])
      expect(warn({}, [], [tx({ amount: 30_000, walletId: 'cc' })])).toEqual([])
    })

    it.each([
      ['an income', tx({ type: 'income', amount: 500_000 })],
      ['a refund', tx({ type: 'refund', amount: 500_000, categoryId: 'food' })],
      ['an incoming transfer', tx({ type: 'transfer', amount: 500_000, walletId: 'bca', toWalletId: 'cash' })],
    ])('counts the full amount of %s that is edited into an expense', (_name, original) => {
      // Cash is at 50.000 with those 500.000 in it: 50.000 − 500.000 − 500.000.
      expect(warn({ cash: 50_000 }, [original], [tx({ amount: 500_000 })])).toEqual([['cash', -950_000]])
      // The money that disappears with the original can't pay for the new version.
      expect(warn({ cash: 500_000 }, [original], [tx({ amount: 1_000 })])).toEqual([['cash', -1_000]])
      expect(warn({ cash: 501_000 }, [original], [tx({ amount: 1_000 })])).toEqual([])
    })

    it('gives an edited expense or transfer its money back first, admin fee included', () => {
      expect(warn({ cash: 0 }, [tx({ amount: 80_000 })], [tx({ amount: 90_000 })])).toEqual([['cash', -10_000]])
      const transfer = [tx({ type: 'transfer', amount: 100_000, walletId: 'bca', toWalletId: 'cash' }), tx({ amount: 2_500, walletId: 'bca' })]
      expect(warn({ bca: 0, cash: 100_000 }, transfer, [tx({ amount: 102_500, walletId: 'bca' })])).toEqual([])
      expect(warn({ bca: 0, cash: 100_000 }, transfer, [tx({ amount: 102_501, walletId: 'bca' })])).toEqual([['bca', -1]])
    })

    it('is also named when the transaction only leaves it', () => {
      const income = tx({ type: 'income', amount: 500_000 })
      expect(warn({ cash: 50_000 }, [income], [{ ...income, walletId: 'bca' }])).toEqual([['cash', -450_000]])
      expect(warn({ cash: 50_000 }, [income], [{ ...income, amount: 100_000 }])).toEqual([['cash', -350_000]])
      expect(warn({ cash: 50_000 }, [income], [{ ...income, date: '2026-10-05' }])).toEqual([['cash', -450_000]]) // "Terjadwal" now
    })

    it('names both when two would go below 0', () => {
      const income = tx({ type: 'income', amount: 500_000 })
      expect(warn({ cash: 50_000 }, [income], [tx({ amount: 500_000, walletId: 'bca' })])).toEqual([['cash', -450_000], ['bca', -500_000]])
      // A transfer moved to two other wallets: its old destination and its new source.
      const transfer = tx({ type: 'transfer', amount: 100_000, walletId: 'cash', toWalletId: 'bca' })
      expect(warn({}, [transfer], [{ ...transfer, walletId: 'gopay', toWalletId: 'cash' }])).toEqual([['bca', -100_000], ['gopay', -100_000]])
      // Swapped: the old destination loses the money twice.
      expect(warn({ cash: 20_000, bca: 80_000 }, [{ ...transfer, amount: 80_000 }], [{ ...transfer, amount: 80_000, walletId: 'bca', toWalletId: 'cash' }])).toEqual([['bca', -80_000]])
    })

    it('ignores what does not count today: before the opening balance or still to come', () => {
      const early = tx({ type: 'income', amount: 500_000, date: '2025-12-31' })
      expect(warn({ cash: 50_000 }, [early], [{ ...early, amount: 1_000 }])).toEqual([])
      expect(warn({ cash: 50_000 }, [early], [tx({ amount: 60_000 })])).toEqual([['cash', -10_000]])
      expect(warn({ cash: 50_000 }, [], [tx({ amount: 60_000, date: '2026-10-05' })])).toEqual([])
      expect(warn({ cash: -50_000 }, [tx({ amount: 60_000 })], [tx({ amount: 60_000, date: '2026-10-05' })])).toEqual([])
    })
  })

  describe('an archived wallet that would not be empty (FR-3.8)', () => {
    const spent = tx({ amount: 25_000, walletId: 'old' })

    it('is named with what would be left in it, above or below 0', () => {
      expect(warn({}, [spent], [{ ...spent, amount: 10_000 }], 'archived')).toEqual([['old', 15_000]])
      expect(warn({}, [spent], [{ ...spent, amount: 40_000 }], 'archived')).toEqual([['old', -15_000]])
      expect(warn({}, [spent], [{ ...spent, walletId: 'cash' }], 'archived')).toEqual([['old', 25_000]])
      expect(warn({}, [spent], [{ ...spent, type: 'income' }], 'archived')).toEqual([['old', 50_000]])
      // On the receiving side of a transfer as well.
      const transfer = tx({ type: 'transfer', amount: 25_000, walletId: 'cash', toWalletId: 'old' })
      expect(warn({ cash: 90_000 }, [transfer], [{ ...transfer, amount: 5_000 }], 'archived')).toEqual([['old', -20_000]])
    })

    it('is named for a date still to come too, which would change it once it arrives', () => {
      // Taken out of today's balance, and back in it only on 5 October.
      expect(warn({}, [spent], [{ ...spent, date: '2026-10-05' }], 'archived')).toEqual([['old', 25_000]])
      // Never part of the balance (before the opening date), but it would be from 5 October.
      const early = { ...spent, date: '2025-12-31' }
      expect(warn({}, [early], [{ ...early, date: '2026-10-05' }], 'archived')).toEqual([['old', -25_000]])
      expect(warn({}, [early], [{ ...early, amount: 30_000 }], 'archived')).toEqual([])
    })

    it('gets that one warning, not a second one for being below 0', () => {
      expect(warn({}, [spent], [{ ...spent, amount: 40_000 }])).toEqual([])
    })

    it('is left out while it stays at 0, and when the transaction has nothing to do with it', () => {
      expect(warn({}, [spent], [{ ...spent, note: 'Obat', time: '09:00' }], 'archived')).toEqual([])
      expect(warn({ old: 5_000 }, [tx({ amount: 1_000 })], [tx({ amount: 2_000 })], 'archived')).toEqual([])
    })

    it('is named again on a later edit while it still is not empty', () => {
      expect(warn({ old: 15_000 }, [spent], [{ ...spent, note: 'Obat' }], 'archived')).toEqual([['old', 15_000]])
      expect(warn({ old: 15_000 }, [spent], [{ ...spent, amount: 40_000 }], 'archived')).toEqual([])
    })
  })
})
