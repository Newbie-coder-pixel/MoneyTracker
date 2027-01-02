import { describe, expect, it } from 'vitest'
import type { Category, Transaction, Wallet } from '../../db/types'
import { moneyFor } from '../../lib/money'
import { signedAmount, transactionTitle } from './transactionDisplay'

const categories = new Map([['food', { id: 'food', name: 'Makan' } as Category]])
const wallets = new Map((['bca', 'riski', 'dina'] as const).map((id) => [id, { id, name: { bca: 'BCA', riski: 'Riski', dina: 'Dina' }[id], type: id === 'bca' ? 'bank' : 'person' } as Wallet]))
const title = (tx: object) => transactionTitle({ type: 'expense', categoryId: 'food', note: '', ...tx } as Transaction, categories, wallets)

describe('transactionTitle', () => {
  it('is the note, or else what the transaction is', () => {
    expect(title({ note: 'Nasi Padang' })).toBe('Nasi Padang')
    expect(title({})).toBe('Makan')
    expect(title({ type: 'transfer', categoryId: undefined })).toBe('Transfer')
    // A note the app wrote itself follows the language.
    expect(title({ type: 'adjustment', categoryId: undefined, note: 'Balance adjustment' })).toBe('Penyesuaian saldo')
  })

  it('says to whom the money of a transfer goes, or from whom it is, when that is a person (FR-11.7)', () => {
    const transfer = (walletId: string, toWalletId: string, note = '') => title({ type: 'transfer', categoryId: undefined, walletId, toWalletId, note })
    expect(transfer('bca', 'riski')).toBe('Uang ke Riski')
    expect(transfer('riski', 'bca')).toBe('Uang dari Riski')
    expect(transfer('riski', 'dina')).toBe('Uang dari Riski ke Dina')
    expect(transfer('bca', 'riski', 'Buat bensin')).toBe('Buat bensin')
    // Between own wallets, or with one that isn't there.
    for (const to of ['bca', 'gone']) expect(transfer('bca', to)).toBe('Transfer')
    // What somebody paid is called by its category, like any expense.
    expect(title({ walletId: 'dina' })).toBe('Makan')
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
