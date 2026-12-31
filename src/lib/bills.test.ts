import { describe, expect, it } from 'vitest'
import type { Recurring, Wallet } from '../db/types'
import { dueDatesForPush, upcomingBills, type BillInput } from './bills'

const kos: Recurring = {
  id: 'kos',
  name: 'Kos',
  template: { type: 'expense', amount: 1_500_000, categoryId: 'cat-housing', walletId: 'bca', note: '' },
  frequency: 'monthly',
  interval: 1,
  dayOfMonth: 1,
  startDate: '2026-01-01',
  mode: 'confirm',
  paused: false,
  createdAt: 0,
}

const card: Wallet = {
  id: 'cc',
  name: 'BCA Card',
  type: 'credit',
  color: '',
  icon: '',
  initialBalance: 0,
  initialDate: '2026-01-01',
  includeInTotal: true,
  statementDay: 25,
  dueDay: 3,
  archived: false,
  order: 0,
  createdAt: 0,
}

describe('upcomingBills', () => {
  it('goes through the transactions once, not again for every card', () => {
    const [cards, days] = [300, 28]
    let looks = 0
    const counted = (tx: BillInput['txs'][number]) => ({ ...tx, get walletId() { return (looks++, tx.walletId) } })
    const txs = Array.from({ length: cards * 10 }, (_, i) => counted({ type: 'expense', amount: 1_000 + (i % cards), walletId: `cc${i % cards}`, date: `2026-09-${String((i % days) + 1).padStart(2, '0')}` }))
    const input = { recurring: [], handled: new Set<string>(), cards: Array.from({ length: cards }, (_, i) => ({ ...card, id: `cc${i}`, name: `Kartu ${i}`, statementDay: 28 })), txs }
    const bills = upcomingBills(input, '2026-09-29', 7)
    expect(bills).toHaveLength(cards)
    expect(bills.find((b) => b.name === 'Kartu 7')?.amount).toBe(10 * 1_007)
    expect(looks).toBeLessThan(txs.length * 30)
    looks = 0
    expect(dueDatesForPush(input, '2026-09-29', 7)).toHaveLength(cards)
    expect(looks).toBeLessThan(txs.length * 30)
  })

  it('counts a transfer between two cards for both, and one from a card to itself for neither', () => {
    const cards = [card, { ...card, id: 'visa', name: 'Visa' }]
    const move = (amount: number, walletId: string, toWalletId: string) => ({ type: 'transfer' as const, amount, walletId, toWalletId, date: '2026-09-10' })
    const amounts = (...txs: BillInput['txs']) => Object.fromEntries(upcomingBills({ recurring: [], handled: new Set(), cards, txs }, '2026-09-29', 7).map((b) => [b.name, b.amount]))
    expect(amounts(move(200_000, 'cc', 'visa'), { type: 'expense', amount: 500_000, walletId: 'visa', date: '2026-09-11' })).toEqual({ 'BCA Card': 200_000, Visa: 300_000 })
    expect(amounts(move(200_000, 'cc', 'cc'))).toEqual({})
  })

  it('lists recurring expenses and unpaid card bills within the window, sorted', () => {
    const bills = upcomingBills(
      { recurring: [kos], handled: new Set(), cards: [card], txs: [{ type: 'expense', amount: 200_000, walletId: 'cc', date: '2026-09-10' }] },
      '2026-09-29',
      7,
    )
    expect(bills.map((b) => [b.name, b.date, b.amount])).toEqual([
      ['Kos', '2026-10-01', 1_500_000],
      ['BCA Card', '2026-10-03', 200_000],
    ])
  })

  it('hides handled occurrences, paused schedules and income', () => {
    const bills = upcomingBills(
      {
        recurring: [kos, { ...kos, id: 'p', paused: true }, { ...kos, id: 'gaji', template: { ...kos.template, type: 'income' } }],
        handled: new Set(['kos:2026-10-01']),
        cards: [],
        txs: [],
      },
      '2026-09-29',
      7,
    )
    expect(bills).toEqual([])
  })

  describe('credit-card bills that were not paid in time', () => {
    const list = (txs: Parameters<typeof upcomingBills>[0]['txs'], today: string, days = 7) =>
      upcomingBills({ recurring: [], handled: new Set(), cards: [card], txs }, today, days).map((b) => [b.date, b.amount, b.overdue, b.carriedOver])
    const spend = (amount: number, date: string) => ({ type: 'expense' as const, amount, walletId: 'cc', date })
    const pay = (amount: number, date: string) => ({ type: 'transfer' as const, amount, walletId: 'bca', toWalletId: 'cc', date })

    it('stay listed after the due date until paid', () => {
      const txs = [spend(1_000_000, '2026-09-10')] // statement 25 Sep, due 3 Oct
      expect(list(txs, '2026-10-03')).toEqual([['2026-10-03', 1_000_000, false, false]])
      expect(list(txs, '2026-10-04')).toEqual([['2026-10-03', 1_000_000, true, false]])
      expect(list(txs, '2026-10-24', 4)).toEqual([['2026-10-03', 1_000_000, true, false]])
      expect(list([...txs, pay(400_000, '2026-10-05')], '2026-10-06')).toEqual([['2026-10-03', 600_000, true, false]])
      expect(list([...txs, pay(1_000_000, '2026-10-05')], '2026-10-06')).toEqual([])
    })

    it('stay listed as carried over after a new statement, apart from the new charges', () => {
      const txs = [spend(1_000_000, '2026-09-10'), spend(300_000, '2026-10-10')] // second statement 25 Oct, due 3 Nov
      expect(list(txs, '2026-10-26')).toEqual([['2026-10-03', 1_000_000, true, true]])
      expect(list(txs, '2026-11-01')).toEqual([
        ['2026-10-03', 1_000_000, true, true],
        ['2026-11-03', 300_000, false, false],
      ])
      // Paying settles the old part first.
      expect(list([...txs, pay(1_000_000, '2026-11-01')], '2026-11-01')).toEqual([['2026-11-03', 300_000, false, false]])
    })

    it('are not lowered by a refund for something bought after the statement', () => {
      const newer = { ...spend(300_000, '2026-09-27'), categoryId: 'shop' }
      const refund = { ...newer, type: 'refund' as const, date: '2026-09-28' }
      expect(list([spend(1_000_000, '2026-09-10'), newer, refund], '2026-09-29')).toEqual([['2026-10-03', 1_000_000, false, false]])
    })

    it('come first and have a key of their own', () => {
      const bills = upcomingBills(
        { recurring: [kos], handled: new Set(), cards: [card], txs: [spend(1_000_000, '2026-08-10'), spend(300_000, '2026-09-10')] },
        '2026-09-29',
        7,
      )
      expect(bills.map((b) => b.key)).toEqual(['credit:cc:2026-09-03', 'recurring:kos:2026-10-01', 'credit:cc:2026-10-03'])
    })
  })
})

describe('dueDatesForPush', () => {
  const spend = (amount: number, date: string) => ({ type: 'expense' as const, amount, walletId: 'cc', date })
  const dues = (txs: ReturnType<typeof spend>[], today: string) => dueDatesForPush({ recurring: [kos], handled: new Set(), cards: [card], txs }, today, 35)

  it('is only dates still to come and their kind, never names or amounts', () => {
    expect(dues([spend(200_000, '2026-09-10')], '2026-09-29')).toEqual([
      { date: '2026-10-01', kind: 'bill' },
      { date: '2026-10-03', kind: 'credit' },
      { date: '2026-11-01', kind: 'bill' },
    ])
    // Overdue: the reminder center handles it, the server can't remind about the past.
    expect(dues([spend(200_000, '2026-09-10')], '2026-10-04')).toEqual([{ date: '2026-11-01', kind: 'bill' }])
  })

  it('has the due date of a new statement even when all of it was carried over', () => {
    expect(dues([spend(200_000, '2026-09-10')], '2026-10-25')).toEqual([
      { date: '2026-11-01', kind: 'bill' },
      { date: '2026-11-03', kind: 'credit' },
    ])
  })
})
