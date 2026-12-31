import { describe, expect, it } from 'vitest'
import type { Category, Transaction } from '../../db/types'
import { moneyFor } from '../../lib/money'
import { signedAmount, transactionTitle } from './transactionDisplay'

const categories = new Map([['food', { id: 'food', name: 'Makan' } as Category]])
const title = (tx: object) => transactionTitle({ type: 'expense', categoryId: 'food', note: '', ...tx } as Transaction, categories)

describe('transactionTitle', () => {
  it('is the note, or else what the transaction is', () => {
    expect(title({ note: 'Nasi Padang' })).toBe('Nasi Padang')
    expect(title({})).toBe('Makan')
    expect(title({ type: 'transfer', categoryId: undefined })).toBe('Transfer')
    // A note the app wrote itself follows the language.
    expect(title({ type: 'adjustment', categoryId: undefined, note: 'Balance adjustment' })).toBe('Penyesuaian saldo')
  })

  it('is text, also for a row that has something else as its note', () => {
    for (const note of [undefined, null, 5, { a: 1 }, ['x']]) expect(title({ note }), JSON.stringify(note)).toBe('Makan')
  })
})

describe('signedAmount', () => {
  const written = (hidden: boolean) =>
    (['expense', 'income', 'refund', 'transfer'] as const).map((type) => signedAmount({ type, amount: 25_000 } as Transaction, moneyFor(hidden)).text)
  const adjusted = (amount: number, hidden: boolean) => signedAmount({ type: 'adjustment', amount } as Transaction, moneyFor(hidden)).text

  it('has a minus for money out and a plus for money in', () => {
    expect(written(false)).toEqual(['-Rp 25.000', '+Rp 25.000', '+Rp 25.000', 'Rp 25.000'])
    expect([adjusted(25_000, false), adjusted(-25_000, false)]).toEqual(['+Rp 25.000', '-Rp 25.000'])
  })

  it('keeps that sign when the amount is hidden, but not the one of an adjustment, which is part of the amount', () => {
    expect(written(true)).toEqual(['-Rp ••••••', '+Rp ••••••', '+Rp ••••••', 'Rp ••••••'])
    expect([adjusted(25_000, true), adjusted(-25_000, true)]).toEqual(['Rp ••••••', 'Rp ••••••'])
  })
})
