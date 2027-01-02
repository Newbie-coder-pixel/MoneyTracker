import { describe, expect, it } from 'vitest'
import type { Transaction, Wallet } from '../db/types'
import { adjustmentFor, balanceWarnings, changeFor, computeBalances, debtChanges, overpaid, totalBalance, totalCreditDebt } from './balance'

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
  // Entered one after the other.
  createdAt: seq,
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

describe('changeFor', () => {
  it('is what a transaction does to each of its wallets, and nothing to any other', () => {
    const of = (over: Partial<Transaction>) => ['cash', 'bca', 'gopay'].map((id) => changeFor(id, tx({ amount: 5_000, toWalletId: 'bca', ...over })))
    expect(of({ type: 'transfer' })).toEqual([-5_000, 5_000, 0])
    // Only a transfer has a destination.
    expect(of({ type: 'expense' })).toEqual([-5_000, 0, 0])
    expect(of({ type: 'income' })).toEqual([5_000, 0, 0])
    expect(of({ type: 'refund' })).toEqual([5_000, 0, 0])
    expect(of({ type: 'adjustment', amount: -5_000 })).toEqual([-5_000, 0, 0])
    expect(of({ type: 'transfer', toWalletId: 'cash' })).toEqual([0, 0, 0])
    // A row that only a broken snapshot can have moves nothing.
    expect(of({ type: 'gift' as 'income' })).toEqual([0, 0, 0])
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
    wallet('riski', { type: 'person', includeInTotal: false }),
    wallet('gone', { type: 'person', includeInTotal: false, archived: true }),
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

  it('never says that a person is below 0, because that is a debt and no mistake, but one who is archived has to stay settled (FR-11.4)', () => {
    expect(warn({}, [], [tx({ amount: 30_000, walletId: 'riski' })])).toEqual([])
    expect(warn({ riski: 50_000, bca: 90_000 }, [], [tx({ type: 'transfer', amount: 80_000, walletId: 'riski', toWalletId: 'bca' })])).toEqual([])
    // What leaves the user's own wallet is as before.
    expect(warn({}, [], [tx({ type: 'transfer', amount: 80_000, walletId: 'bca', toWalletId: 'riski' })])).toEqual([['bca', -80_000]])
    const lent = tx({ type: 'transfer', amount: 80_000, walletId: 'bca', toWalletId: 'gone' })
    expect(warn({ bca: 90_000 }, [lent], [{ ...lent, amount: 50_000 }], 'archived')).toEqual([['gone', -30_000]])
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

describe('overpaid (FR-11.5)', () => {
  const wallets = [wallet('bca', { type: 'bank' }), wallet('riski', { type: 'person' }), wallet('dina', { type: 'person' })]
  const pay = (amount: number, over: Partial<Transaction> = {}) => tx({ type: 'transfer', amount, walletId: 'bca', toWalletId: 'riski', ...over })
  const back = (amount: number, over: Partial<Transaction> = {}) => pay(amount, { walletId: 'riski', toWalletId: 'bca', ...over })
  /** Who gets or pays too much, and what their balance is then. */
  const over = (txs: Transaction[], next: Transaction | Transaction[], original?: Transaction) => overpaid(wallets, txs, [next].flat(), today, original).map((o) => [o.person.id, o.before, o.after, ...(o.planned ? ['planned'] : [])])
  /** The user owes Riski 100.000. */
  const debt = tx({ amount: 100_000, walletId: 'riski' })
  /** Riski owes the user 100.000. */
  const loan = pay(100_000)

  it('is a payment of more than is owed, in either direction (example of the user)', () => {
    expect(over([debt], pay(150_000))).toEqual([['riski', -100_000, 50_000]])
    expect(over([loan], back(150_000))).toEqual([['riski', 100_000, -50_000]])
    for (const amount of [1, 99_999, 100_000]) expect([...over([debt], pay(amount)), ...over([loan], back(amount))]).toEqual([])
  })

  it('is not a loan, whether it is the first one or another one', () => {
    for (const [txs, next] of [[[], pay(150_000)], [[], back(150_000)], [[loan], pay(150_000)], [[debt], back(150_000)]] as const) expect(over([...txs], next)).toEqual([])
    // Nor is it about wallets of the user.
    expect(over([tx({ amount: 100_000, walletId: 'bca' })], tx({ type: 'income', amount: 500_000, walletId: 'bca' }))).toEqual([])
  })

  it('looks at both people when one pays the other for the user', () => {
    const owed = tx({ amount: 30_000, walletId: 'dina' })
    expect(over([loan, owed], pay(120_000, { walletId: 'riski', toWalletId: 'dina' }))).toEqual([['riski', 100_000, -20_000], ['dina', -30_000, 90_000]])
    expect(over([loan, owed], pay(30_000, { walletId: 'riski', toWalletId: 'dina' }))).toEqual([])
  })

  it('takes the version that is stored out first', () => {
    const paid = pay(100_000)
    expect(over([debt, paid], { ...paid, note: 'Kos' }, paid)).toEqual([])
    expect(over([debt, paid], { ...paid, amount: 120_000 }, paid)).toEqual([['riski', -100_000, 20_000]])
    // Without it nothing is owed, so the same again is a loan.
    expect(over([debt, paid], pay(100_000))).toEqual([])
  })

  it('is not a stored loan that was paid back since, until the edit leaves less than that', () => {
    const txs = [loan, back(40_000)]
    for (const amount of [100_000, 250_000, 40_000]) expect(over(txs, { ...loan, amount }, loan)).toEqual([])
    expect(over(txs, { ...loan, amount: 30_000 }, loan)).toEqual([['riski', -40_000, -10_000]])
    // All of it was paid back.
    const settled = [loan, back(100_000)]
    expect(over(settled, { ...loan, amount: 120_000 }, loan)).toEqual([])
    expect(over(settled, { ...loan, amount: 80_000 }, loan)).toEqual([['riski', -100_000, -20_000]])
    // A date in the past or an earlier hour changes nothing about that.
    expect(over(txs, { ...loan, date: '2026-09-15' }, loan)).toEqual([])
  })

  it('is not a stored payment that was right, after which more was lent', () => {
    const paid = pay(100_000)
    const txs = [debt, paid, pay(50_000)]
    expect(over(txs, { ...paid, note: 'Kos' }, paid)).toEqual([])
    expect(over(txs, { ...paid, amount: 90_000 }, paid)).toEqual([])
  })

  it('is a stored "Ikhlaskan" that becomes more than was owed, but not a lunch of someone who owed less than that', () => {
    const letOff = tx({ amount: 100_000, walletId: 'riski' })
    expect(over([loan, letOff], { ...letOff, amount: 60_000 }, letOff)).toEqual([])
    expect(over([loan, letOff], { ...letOff, amount: 130_000 }, letOff)).toEqual([['riski', 100_000, -30_000]])
    const mine = tx({ type: 'income', amount: 100_000, walletId: 'riski' })
    expect(over([debt, mine], mine, mine)).toEqual([])
    expect(over([debt, mine], { ...mine, amount: 900_000 }, mine)).toEqual([['riski', -100_000, 800_000]])
    const lunch = tx({ amount: 150_000, walletId: 'riski' })
    expect(over([loan, lunch], { ...lunch, note: 'Soto' }, lunch)).toEqual([])
    // Someone who is only now named as the one who paid, as for a new expense.
    const bought = tx({ amount: 150_000, walletId: 'bca' })
    expect(over([loan, bought], { ...bought, walletId: 'riski' }, bought)).toEqual([])
  })

  it('knows a payment of a schedule by when it was recorded, because its hour is always 00:00', () => {
    const borrowed = back(100_000, { time: '10:00' })
    const paid = pay(100_000, { time: '00:00', recurringId: 'r', occurrenceDate: borrowed.date })
    expect(over([borrowed, paid], { ...paid, amount: 150_000 }, paid)).toEqual([['riski', -100_000, 50_000]])
    expect(over([borrowed, paid], { ...paid, amount: 80_000 }, paid)).toEqual([])
    // And what was borrowed is no payment either.
    expect(over([borrowed, paid], { ...borrowed, amount: 120_000 }, borrowed)).toEqual([])
    expect(over([borrowed, paid], { ...borrowed, amount: 80_000 }, borrowed)).toEqual([['riski', 100_000, 20_000]])
  })

  it('also names the person an edit takes the transaction away from', () => {
    const txs = [loan, back(40_000)]
    expect(over(txs, { ...loan, toWalletId: 'dina' }, loan)).toEqual([['riski', -40_000, -40_000]])
    // Dina paid for lunch and got the money back, but it was the user who paid.
    const lunch = tx({ amount: 50_000, walletId: 'dina' })
    expect(over([lunch, pay(50_000, { toWalletId: 'dina' })], { ...lunch, walletId: 'bca' }, lunch)).toEqual([['dina', 50_000, 50_000]])
  })

  it('is a copy of a payment when less than that is left, but not of a loan or of a lunch', () => {
    const copy = (txs: Transaction[], stored: Transaction) => overpaid(wallets, txs, [{ ...stored, date: today }], today, stored, true).map((o) => [o.person.id, o.before, o.after, ...(o.planned ? ['planned'] : [])])
    // Everything is settled, and it was this one that did it.
    for (const last of [back(100_000), tx({ amount: 100_000, walletId: 'riski' })]) expect(copy([loan, last], last)).toEqual([['riski', 0, -100_000]])
    for (const last of [pay(100_000), tx({ type: 'income', amount: 100_000, walletId: 'riski' })]) expect(copy([debt, last], last)).toEqual([['riski', 0, 100_000]])
    const part = back(70_000)
    expect(copy([loan, part], part)).toEqual([['riski', 30_000, -40_000]])
    const half = back(50_000)
    expect(copy([loan, half], half)).toEqual([])
    // The same loan, or the same lunch that Riski pays, once more after it was settled.
    expect(copy([loan, back(100_000)], loan)).toEqual([])
    expect(copy([debt, pay(100_000)], debt)).toEqual([])
    // A copy is something new: what was a loan once is a payment now that the user owes something.
    const borrowed = back(50_000)
    expect(copy([loan, back(100_000), borrowed], loan)).toEqual([['riski', -50_000, 50_000]])
    expect(copy([debt, pay(100_000), pay(50_000)], debt)).toEqual([['riski', 50_000, -50_000]])
    // Paid today as well, one that is still to come is more than what is left then.
    const planned = pay(60_000, { date: '2026-10-05' })
    expect(copy([debt, planned], planned)).toEqual([['riski', -100_000, 20_000, 'planned']])
  })

  it('counts the admin fee of whoever sends the money', () => {
    const fee = (walletId: string, over: Partial<Transaction> = {}) => tx({ amount: 2_500, walletId, categoryId: 'cat-admin-fee', ...over })
    // Riski pays everything back, and the fee on top of it: that is paid for the user.
    expect(over([loan], [back(100_000), fee('riski')])).toEqual([['riski', 100_000, -2_500]])
    expect(over([loan], [back(97_500), fee('riski')])).toEqual([])
    // The one of the user doesn't change what is owed.
    expect(over([debt], [pay(100_000), fee('bca')])).toEqual([])
    // The stored fee goes out together with its transfer.
    const paid = back(97_500)
    expect(over([loan, paid, fee('riski', { linkedId: paid.id })], [paid, fee('riski')], paid)).toEqual([])
  })

  it('goes by what is owed today, also for a payment that is entered later', () => {
    const since = { ...debt, date: '2026-09-20' }
    expect(over([since], pay(100_000, { date: '2026-09-10' }))).toEqual([])
    expect(over([since], pay(130_000, { date: '2026-09-10' }))).toEqual([['riski', -100_000, 30_000]])
  })

  it('counts what is planned: up to its own day, or with a note that it is only together', () => {
    const planned = pay(80_000, { date: '2026-10-05' })
    expect(over([debt, planned], pay(50_000, { date: '2026-10-08' }))).toEqual([['riski', -20_000, 30_000]])
    expect(over([debt, planned], pay(50_000))).toEqual([['riski', -100_000, 30_000, 'planned']])
    expect(over([debt, planned], pay(20_000))).toEqual([])
    // A stored one that changes what is left for the planned one.
    const part = pay(20_000)
    expect(over([debt, part, planned], part, part)).toEqual([])
    expect(over([debt, part, planned], { ...part, amount: 50_000 }, part)).toEqual([['riski', -100_000, 30_000, 'planned']])
    // There is more to come that the user will owe.
    expect(over([debt, planned, tx({ amount: 500_000, walletId: 'riski', date: '2026-10-09' })], pay(50_000))).toEqual([])
  })

  it('is nothing for a transaction that does not count for this person: it is from before what was owed at the start', () => {
    const opened = [wallet('riski', { type: 'person', initialBalance: -100_000, initialDate: '2026-09-10' })]
    const of = (date: string) => overpaid(opened, [], [pay(150_000, { date })], today).length
    expect([of('2026-09-09'), of('2026-09-10')]).toEqual([0, 1])
  })
})

describe('debtChanges (FR-11.5)', () => {
  const people = new Map([wallet('riski', { type: 'person' }), wallet('dina', { type: 'person', initialDate: '2026-09-10' })].map((w) => [w.id, w]))
  const balances = new Map([['bca', 9_000_000], ['riski', -100_000]])
  const change = (over: Partial<Transaction>) => debtChanges(people, balances, tx({ type: 'transfer', amount: 150_000, walletId: 'bca', toWalletId: 'riski', ...over }), today).map((c) => [c.person.id, c.before, c.after])

  it('is what is owed before and after, for each person in it and for no wallet', () => {
    expect(change({})).toEqual([['riski', -100_000, 50_000]])
    expect(change({ walletId: 'riski', toWalletId: 'bca' })).toEqual([['riski', -100_000, -250_000]])
    // Someone who isn't among the balances owes nothing.
    expect(change({ walletId: 'dina', date: '2026-09-10' })).toEqual([['dina', 0, -150_000], ['riski', -100_000, 50_000]])
    expect(change({ toWalletId: 'gopay' })).toEqual([])
    expect(change({ type: 'expense', walletId: 'riski', toWalletId: undefined })).toEqual([['riski', -100_000, -250_000]])
  })

  it('is nothing on a day that does not count for this person', () => {
    expect(change({ walletId: 'dina', date: '2026-09-09' })).toEqual([['riski', -100_000, 50_000]])
    expect(change({ date: '2026-10-01' })).toEqual([])
  })
})
