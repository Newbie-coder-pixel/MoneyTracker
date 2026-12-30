import { describe, expect, it } from 'vitest'
import type { Transaction } from '../db/types'
import { computeBalances } from './balance'
import { cardStatement, limitUsage } from './creditCard'

const tx = (over: Partial<Transaction>): Transaction => ({
  id: Math.random().toString(),
  type: 'expense',
  amount: 0,
  walletId: 'cc',
  date: '2026-09-01',
  time: '12:00',
  note: '',
  createdAt: 0,
  updatedAt: 0,
  ...over,
})
const payment = (amount: number, date: string) => tx({ type: 'transfer', amount, walletId: 'bca', toWalletId: 'cc', date })
const buy = (amount: number, date: string, categoryId = 'shop') => tx({ amount, date, categoryId })
const refund = (amount: number, date: string, categoryId = 'shop') => tx({ type: 'refund', amount, date, categoryId })

/** Printed on the 25th, due on the 15th of the next month. */
const card = { id: 'cc', statementDay: 25, dueDay: 15, initialBalance: 0, initialDate: '2026-01-01' }

describe('cardStatement', () => {
  it('bills everything owed on the statement date, older debt included', () => {
    const s = cardStatement(
      card,
      [
        tx({ amount: 280_000, date: '2026-09-02' }),
        tx({ amount: 95_000, date: '2026-09-25' }), // on the statement date: included
        tx({ amount: 75_000, date: '2026-09-26' }), // next cycle
        tx({ amount: 10_000, date: '2026-08-25' }), // previous cycle, never paid
      ],
      '2026-10-01',
    )
    expect(s).toEqual({
      statementDate: '2026-09-25',
      dueDate: '2026-10-15',
      billAmount: 385_000,
      carriedOver: 10_000,
      carriedOverDueDate: '2026-09-15',
      newCharges: 375_000,
      paid: false,
      overdue: false,
    })
  })

  it('keeps an unpaid bill after its due date and in the next statement', () => {
    const txs = [tx({ amount: 1_000_000, date: '2026-09-10' })]
    expect(cardStatement(card, txs, '2026-10-15')).toMatchObject({ billAmount: 1_000_000, overdue: false }) // due today
    expect(cardStatement(card, txs, '2026-10-16')).toMatchObject({ billAmount: 1_000_000, overdue: true, paid: false })
    expect(cardStatement(card, txs, '2026-10-25')).toMatchObject({
      statementDate: '2026-10-25',
      dueDate: '2026-11-15',
      billAmount: 1_000_000,
      carriedOver: 1_000_000,
      carriedOverDueDate: '2026-10-15',
      newCharges: 0,
      overdue: false,
    })
    // Still there two statements later.
    expect(cardStatement(card, txs, '2026-11-30')).toMatchObject({ billAmount: 1_000_000, carriedOver: 1_000_000 })
  })

  it('is 0 when the debt was paid before the statement date', () => {
    const s = cardStatement(card, [tx({ amount: 1_000_000, date: '2026-09-10' }), payment(1_000_000, '2026-09-20')], '2026-10-01')
    expect(s).toMatchObject({ billAmount: 0, paid: true, overdue: false })
  })

  it('is paid once payments after the statement cover it', () => {
    const s = cardStatement(card, [tx({ amount: 500_000, date: '2026-09-10' }), payment(500_000, '2026-09-28')], '2026-10-20')
    expect(s).toMatchObject({ billAmount: 0, paid: true, overdue: false })
  })

  it('is 0 when the purchase was refunded after the statement date', () => {
    const s = cardStatement(card, [tx({ amount: 1_000_000, date: '2026-09-10' }), tx({ type: 'refund', amount: 1_000_000, date: '2026-09-28' })], '2026-10-01')
    expect(s).toMatchObject({ billAmount: 0, paid: true })
  })

  it('bills money moved out of the card, such as an e-wallet top up', () => {
    const topUp = tx({ type: 'transfer', amount: 500_000, walletId: 'cc', toWalletId: 'gopay', date: '2026-09-10' })
    expect(cardStatement(card, [topUp], '2026-10-01')?.billAmount).toBe(500_000)
  })

  it('counts income and upward adjustments on the card as payments, but not new charges', () => {
    const bill = tx({ amount: 1_000_000, date: '2026-09-10' })
    const after = (over: Partial<Transaction>) => cardStatement(card, [bill, tx({ date: '2026-09-28', ...over })], '2026-10-01')?.billAmount
    expect(after({ type: 'income', amount: 100_000 })).toBe(900_000) // cashback
    expect(after({ type: 'adjustment', amount: 200_000 })).toBe(800_000)
    // These belong to the next statement.
    expect(after({ type: 'adjustment', amount: -200_000 })).toBe(1_000_000)
    expect(after({ amount: 300_000 })).toBe(1_000_000)
    expect(after({ type: 'transfer', amount: 300_000, toWalletId: 'gopay' })).toBe(1_000_000)
  })

  it('ignores a payment until its date arrives', () => {
    const txs = [tx({ amount: 1_000_000, date: '2026-09-10' }), payment(1_000_000, '2026-10-10')]
    expect(cardStatement(card, txs, '2026-10-09')?.billAmount).toBe(1_000_000)
    expect(cardStatement(card, txs, '2026-10-10')?.billAmount).toBe(0)
  })

  it('handles a statement day later in the month than today', () => {
    expect(cardStatement(card, [], '2026-09-10')?.statementDate).toBe('2026-08-25')
  })

  it('needs statement and due days', () => {
    expect(cardStatement({ id: 'cc', initialBalance: 0, initialDate: '2026-01-01' }, [], '2026-10-01')).toBeNull()
  })
})

describe('payments settle the oldest debt first', () => {
  // 1.000.000 left over from the September statement, 300.000 new on the October one.
  const charges = [tx({ amount: 1_000_000, date: '2026-09-10' }), tx({ amount: 300_000, date: '2026-10-05' })]
  const today = '2026-11-01'
  const after = (...payments: Transaction[]) => {
    const s = cardStatement(card, [...charges, ...payments], today)!
    return [s.billAmount, s.carriedOver, s.newCharges]
  }

  it('lowers the carried-over amount before the new charges', () => {
    expect(after()).toEqual([1_300_000, 1_000_000, 300_000])
    expect(after(payment(400_000, '2026-10-28'))).toEqual([900_000, 600_000, 300_000])
    expect(after(payment(1_000_000, '2026-10-28'))).toEqual([300_000, 0, 300_000])
    expect(after(payment(1_100_000, '2026-10-28'))).toEqual([200_000, 0, 200_000])
    expect(after(payment(1_300_000, '2026-10-28'))).toEqual([0, 0, 0])
    expect(after(payment(2_000_000, '2026-10-28'))).toEqual([0, 0, 0])
  })

  it('counts a payment made between the two statements the same way', () => {
    expect(after(payment(400_000, '2026-10-20'))).toEqual([900_000, 600_000, 300_000])
    expect(after(payment(400_000, '2026-10-20'), payment(700_000, '2026-10-28'))).toEqual([200_000, 0, 200_000])
  })

  it('always splits the bill exactly into carried over + new charges', () => {
    for (let early = 0; early <= 1_500_000; early += 150_000) {
      for (let late = 0; late <= 1_500_000; late += 150_000) {
        const [bill, carriedOver, newCharges] = after(payment(early, '2026-10-20'), payment(late, '2026-10-28'))
        const label = `${early} + ${late}`
        expect(bill, label).toBe(Math.max(0, 1_300_000 - early - late))
        expect(carriedOver, label).toBe(Math.max(0, 1_000_000 - early - late))
        expect(carriedOver + newCharges, label).toBe(bill)
      }
    }
  })
})

describe('a refund after the statement (FR-3.7)', () => {
  /** The bill of 25 September, Rp 1.000.000, after these later transactions. */
  const billAfter = (...later: Transaction[]) => cardStatement(card, [buy(1_000_000, '2026-09-10'), ...later], '2026-10-10')?.billAmount

  it('leaves the bill alone when it cancels a purchase made after the statement', () => {
    expect(billAfter(buy(300_000, '2026-09-27'), refund(300_000, '2026-09-28'))).toBe(1_000_000)
  })

  it('lowers the bill when there is no newer purchase it could be for', () => {
    expect(billAfter(refund(1_000_000, '2026-09-28'))).toBe(0)
    // Another category, another wallet, or not a purchase at all.
    expect(billAfter(buy(300_000, '2026-09-27', 'food'), refund(300_000, '2026-09-28'))).toBe(700_000)
    expect(billAfter({ ...buy(300_000, '2026-09-27'), walletId: 'bca' }, refund(300_000, '2026-09-28'))).toBe(700_000)
    expect(billAfter(tx({ type: 'transfer', amount: 300_000, toWalletId: 'gopay', date: '2026-09-27' }), refund(300_000, '2026-09-28'))).toBe(700_000)
  })

  it('lowers the bill only by what the newer purchase leaves over', () => {
    expect(billAfter(buy(300_000, '2026-09-27'), refund(500_000, '2026-09-28'))).toBe(800_000)
  })

  it('cannot be for a purchase dated after it, but may be for one on the same day', () => {
    expect(billAfter(refund(300_000, '2026-09-27'), buy(300_000, '2026-09-28'))).toBe(700_000)
    // Which one came first is not certain, so the bill stays the higher one.
    expect(billAfter(refund(300_000, '2026-09-28'), buy(300_000, '2026-09-28'))).toBe(1_000_000)
  })

  it('cancels each purchase only once', () => {
    expect(billAfter(buy(300_000, '2026-09-27'), refund(300_000, '2026-09-28'), refund(300_000, '2026-09-29'))).toBe(700_000)
    expect(billAfter(buy(300_000, '2026-09-27'), refund(200_000, '2026-09-28'), refund(200_000, '2026-09-29'))).toBe(900_000)
  })

  it('takes refunds by date, in whatever order they were typed in', () => {
    // The first refund can only be for the first purchase. Were the later one to take that
    // purchase, Rp 100.000 too much would come off the bill.
    const later = [refund(300_000, '2026-10-05'), buy(300_000, '2026-10-04'), refund(100_000, '2026-09-28'), buy(100_000, '2026-09-27')]
    expect(billAfter(...later)).toBe(1_000_000)
    expect(billAfter(...later.reverse())).toBe(1_000_000)
  })

  it('counts neither a purchase nor a refund before its date arrives', () => {
    const waiting = [buy(300_000, '2026-10-11'), refund(300_000, '2026-10-12')]
    expect(billAfter(...waiting)).toBe(1_000_000)
    expect(billAfter(buy(300_000, '2026-09-27'), refund(300_000, '2026-09-28'), refund(400_000, '2026-10-11'))).toBe(1_000_000)
  })
})

describe('a refund when part of the bill was carried over', () => {
  // Rp 1.000.000 left over from the September statement, Rp 300.000 new on the October one.
  const parts = (...later: Transaction[]) => {
    const s = cardStatement(card, [buy(1_000_000, '2026-09-10'), buy(300_000, '2026-10-05'), ...later], '2026-11-01')!
    return [s.billAmount, s.carriedOver, s.newCharges]
  }

  it('cancels what was bought after the previous statement before it lowers the carried over part', () => {
    expect(parts(refund(200_000, '2026-10-28'))).toEqual([1_100_000, 1_000_000, 100_000])
    expect(parts(refund(300_000, '2026-10-28'))).toEqual([1_000_000, 1_000_000, 0])
    expect(parts(refund(500_000, '2026-10-28'))).toEqual([800_000, 800_000, 0])
    // Between the two statements: after the new purchase, or before it.
    expect(parts(refund(300_000, '2026-10-06'))).toEqual([1_000_000, 1_000_000, 0])
    expect(parts(refund(300_000, '2026-10-01'))).toEqual([1_000_000, 700_000, 300_000])
  })

  it('cancels a purchase made after both statements first', () => {
    expect(parts(buy(100_000, '2026-10-27'), refund(300_000, '2026-10-28'))).toEqual([1_100_000, 1_000_000, 100_000])
    expect(parts(buy(100_000, '2026-10-27'), refund(300_000, '2026-10-28'), payment(400_000, '2026-10-29'))).toEqual([700_000, 600_000, 100_000])
  })

  it('always gives two parts that add up to the bill and are never negative, whatever happened', () => {
    const today = '2026-11-01'
    const mixes = (n: number): number[][] => (n ? mixes(n - 1).flatMap((mix) => [0, 100_000, 300_000].map((amount) => [...mix, amount])) : [[]])
    for (const mix of mixes(8)) {
      const [billed, bought, newer, refund1, refund2, refund3, refund4, paid] = mix
      const txs = [
        buy(billed, '2026-09-10'),
        // Between the statements of 25 September and 25 October.
        refund(refund1, '2026-10-01'),
        buy(bought, '2026-10-05'),
        refund(refund2, '2026-10-10'),
        // After both.
        refund(refund3, '2026-10-26'),
        payment(paid, '2026-10-26'),
        buy(newer, '2026-10-27'),
        refund(refund4, '2026-10-28'),
      ]
      const { billAmount, carriedOver, newCharges } = cardStatement(card, txs, today)!
      const label = mix.join(' ')
      expect(carriedOver + newCharges, label).toBe(billAmount)
      expect(Math.min(carriedOver, newCharges), label).toBeGreaterThanOrEqual(0)
      // Never more than the card owes today, never less than if every refund came off the bill.
      const owed = (date: string) => -computeBalances([card], txs, date).get('cc')!
      expect(billAmount, label).toBeLessThanOrEqual(Math.max(0, owed(today)))
      expect(billAmount, label).toBeGreaterThanOrEqual(owed('2026-10-25') - refund3 - refund4 - paid)
    }
  })
})

describe('a card with an opening debt', () => {
  // createdAt is when the row was typed in; only the opening balance date counts.
  const added = (initialDate: string) => ({ ...card, initialBalance: -1_000_000, initialDate, createdAt: new Date('2026-12-31T12:00:00').getTime() })

  it('bills the opening debt like any other debt', () => {
    expect(cardStatement(added('2026-01-01'), [], '2026-10-01')?.billAmount).toBe(1_000_000)
  })

  it('added before the last due date: billed right away, and overdue once that date passes', () => {
    // Statement of 25 Sep, due 15 Oct.
    expect(cardStatement(added('2026-10-10'), [], '2026-10-10')).toMatchObject({ billAmount: 1_000_000, dueDate: '2026-10-15', overdue: false })
    expect(cardStatement(added('2026-10-15'), [], '2026-10-15')).toMatchObject({ billAmount: 1_000_000, overdue: false })
    expect(cardStatement(added('2026-10-10'), [], '2026-10-16')).toMatchObject({ billAmount: 1_000_000, overdue: true })
    expect(cardStatement(added('2026-10-10'), [], '2026-10-26')).toMatchObject({ billAmount: 1_000_000, carriedOver: 1_000_000 })
  })

  it('added after the last due date: not overdue at once, first billed on the next statement', () => {
    expect(cardStatement(added('2026-10-16'), [], '2026-10-16')).toMatchObject({ billAmount: 0, overdue: false })
    expect(cardStatement(added('2026-10-20'), [], '2026-10-24')).toMatchObject({ billAmount: 0, overdue: false })
    // It is new on the next statement, not something carried over from a bill the app never showed.
    expect(cardStatement(added('2026-10-20'), [], '2026-10-25')).toMatchObject({
      dueDate: '2026-11-15',
      billAmount: 1_000_000,
      carriedOver: 0,
      newCharges: 1_000_000,
      overdue: false,
    })
    expect(cardStatement(added('2026-10-20'), [], '2026-11-16')).toMatchObject({ billAmount: 1_000_000, overdue: true })
  })

  it('ignores a payment from before the opening date, which the opening debt already reflects', () => {
    expect(cardStatement(added('2026-10-10'), [payment(400_000, '2026-10-01')], '2026-10-12')?.billAmount).toBe(1_000_000)
    expect(cardStatement(added('2026-10-10'), [payment(400_000, '2026-10-11')], '2026-10-12')?.billAmount).toBe(600_000)
  })
})

describe('limitUsage', () => {
  it('is debt over limit', () => {
    expect(limitUsage(-450_000, 5_000_000)).toBeCloseTo(0.09)
    expect(limitUsage(100, 5_000_000)).toBe(0)
  })
})
