import { describe, expect, it } from 'vitest'
import type { Transaction } from '../db/types'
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
