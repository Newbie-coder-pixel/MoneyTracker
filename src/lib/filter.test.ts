import { describe, expect, it } from 'vitest'
import type { Transaction } from '../db/types'
import { filterFromParams, filterToParams, filterTransactions, groupByDay, limitGroups, narrowedBy } from './filter'

const tx = (over: Partial<Transaction>): Transaction => ({
  id: Math.random().toString(),
  type: 'expense',
  amount: 10_000,
  walletId: 'cash',
  date: '2026-09-29',
  time: '12:00',
  note: '',
  createdAt: 0,
  updatedAt: 0,
  ...over,
})

const names: Record<string, string> = { food: 'Makan & Minum', transport: 'Transportasi' }
const name = (id: string) => names[id]

describe('filterTransactions', () => {
  const txs = [
    tx({ note: 'Makan siang Padang', categoryId: 'food' }),
    tx({ note: 'Ojol ke kantor', categoryId: 'transport', walletId: 'gopay', amount: 18_000 }),
    tx({ type: 'transfer', walletId: 'bca', toWalletId: 'gopay', amount: 200_000, date: '2026-09-26' }),
    tx({ type: 'income', categoryId: 'salary', amount: 6_500_000, walletId: 'bca' }),
  ]

  it('searches note and category name, case-insensitively', () => {
    expect(filterTransactions(txs, { q: 'padang' }, name)).toHaveLength(1)
    expect(filterTransactions(txs, { q: 'TRANSPORT' }, name)).toHaveLength(1)
  })

  it('searches past a transaction without a note, which an old backup can have', () => {
    const { note: _, ...bare } = tx({ categoryId: 'food' })
    const rows = [bare as Transaction, tx({ note: { a: 1 } as unknown as string }), ...txs]
    expect(filterTransactions(rows, { q: 'padang' }, name)).toHaveLength(1)
    expect(filterTransactions(rows, { q: 'makan' }, name)).toHaveLength(2)
  })

  it('finds a person by name on either side, also when there is a note (FR-11.7)', () => {
    const people: Record<string, string> = { riski: 'Riski Pratama', dina: 'Dina' }
    const rows = [
      tx({ type: 'transfer', walletId: 'bca', toWalletId: 'riski' }),
      tx({ type: 'transfer', walletId: 'riski', toWalletId: 'bca', note: 'Cicilan pertama' }),
      tx({ walletId: 'riski', categoryId: 'food', note: 'Soto' }),
      tx({ walletId: 'dina', categoryId: 'food', note: 'Kado buat Riski' }),
      ...txs,
    ]
    const found = (q: string) => rows.indexOf(filterTransactions(rows, { q }, name, (id) => people[id])[0])
    expect(filterTransactions(rows, { q: 'riski' }, name, (id) => people[id])).toHaveLength(4)
    expect(filterTransactions(rows, { q: ' PRATAMA ' }, name, (id) => people[id])).toHaveLength(3)
    expect(found('dina')).toBe(3)
    // The names of own wallets are in the filter, and not in the search.
    expect(filterTransactions(rows, { q: 'bca' }, name, (id) => people[id])).toHaveLength(0)
  })

  it('matches a wallet on either side of a transfer', () => {
    expect(filterTransactions(txs, { walletId: 'gopay' }, name)).toHaveLength(2)
  })

  it('filters by type, date and amount range', () => {
    expect(filterTransactions(txs, { type: 'income' }, name)).toHaveLength(1)
    expect(filterTransactions(txs, { from: '2026-09-27' }, name)).toHaveLength(3)
    expect(filterTransactions(txs, { min: 15_000, max: 250_000 }, name)).toHaveLength(2)
  })
})

describe('narrowedBy', () => {
  it('names every filter besides the period and the wallet', () => {
    expect(narrowedBy({ from: '2026-12-01', to: '2026-12-31', walletId: 'bca' })).toEqual([])
    expect(narrowedBy({ q: 'kopi' })).toEqual(['q'])
    expect(narrowedBy({ type: 'expense', categoryIds: ['food', 'fun'] })).toEqual(['type', 'cat'])
    expect(narrowedBy({ min: 0 })).toEqual(['amount'])
    expect(narrowedBy({ q: 'kopi', type: 'income', categoryIds: ['food'], min: 1, max: 5 })).toEqual(['q', 'type', 'cat', 'amount'])
    expect(narrowedBy({ categoryIds: [] })).toEqual([])
  })
})

describe('URL params round-trip', () => {
  it('preserves filters and unrelated params', () => {
    const params = filterToParams({ q: 'kopi', categoryIds: ['food'], min: 1000 }, new URLSearchParams('add=expense'))
    expect(params.get('add')).toBe('expense')
    expect(filterFromParams(params)).toEqual({ q: 'kopi', categoryIds: ['food'], min: 1000, type: undefined, walletId: undefined, from: undefined, to: undefined, max: undefined })
  })

  it('ignores unknown types', () => {
    expect(filterFromParams(new URLSearchParams('type=bogus')).type).toBeUndefined()
  })
})

describe('groupByDay', () => {
  it('groups consecutive days with subtotals', () => {
    const txs = [
      tx({ date: '2026-09-29', amount: 25_000 }),
      tx({ date: '2026-09-29', type: 'income', amount: 100 }),
      tx({ date: '2026-09-28', amount: 5_000 }),
      tx({ date: '2026-09-28', type: 'refund', amount: 1_000 }),
    ]
    expect(groupByDay(txs, '2026-09-29').map((g) => [g.date, g.expense, g.income])).toEqual([
      ['2026-09-29', 25_000, 100],
      ['2026-09-28', 4_000, 0],
    ])
  })

  it('lists a day that has not arrived yet, without a subtotal', () => {
    const txs = [tx({ date: '2026-10-05', amount: 400_000 }), tx({ date: '2026-09-29', amount: 25_000 })]
    expect(groupByDay(txs, '2026-10-04').map((g) => [g.date, g.txs.length, g.expense])).toEqual([
      ['2026-10-05', 1, 0],
      ['2026-09-29', 1, 25_000],
    ])
    expect(groupByDay(txs, '2026-10-05')[0].expense).toBe(400_000)
  })
})

describe('several categories', () => {
  it('round-trips through the URL and matches any of them', () => {
    const params = filterToParams({ categoryIds: ['food', 'transport'] })
    expect(params.get('cat')).toBe('food,transport')
    const filter = filterFromParams(params)
    expect(filter.categoryIds).toEqual(['food', 'transport'])
    const txs = [tx({ categoryId: 'food' }), tx({ categoryId: 'transport' }), tx({ categoryId: 'fun' }), tx({ type: 'transfer' })]
    expect(filterTransactions(txs, filter, () => undefined)).toHaveLength(2)
  })
})

describe('limitGroups', () => {
  it('cuts the list but keeps each day\'s full subtotal', () => {
    const txs = [
      tx({ date: '2026-09-29', amount: 1_000, categoryId: 'a' }),
      tx({ date: '2026-09-29', amount: 2_000, categoryId: 'a' }),
      tx({ date: '2026-09-28', amount: 5_000, categoryId: 'a' }),
    ]
    const groups = groupByDay(txs, '2026-09-29')
    const shown = limitGroups(groups, 1)
    expect(shown).toHaveLength(1)
    expect(shown[0].txs).toHaveLength(1)
    expect(shown[0].expense).toBe(3_000)
    expect(limitGroups(groups, 10)).toEqual(groups)
  })
})
