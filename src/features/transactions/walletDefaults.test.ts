import { describe, expect, it } from 'vitest'
import type { Wallet, WalletType } from '../../db/types'
import { defaultWallets, offeredWallets, walletsFor } from './walletDefaults'

const wallet = (id: string, type: WalletType = 'bank', over: Partial<Wallet> = {}): Wallet => ({ id, name: id, type, color: '', icon: '', initialBalance: 0, initialDate: '2026-12-01', includeInTotal: true, archived: false, order: 0, createdAt: 0, ...over })
const [cash, bca, visa, riski, dina] = [wallet('cash', 'cash'), wallet('bca'), wallet('visa', 'credit'), wallet('riski', 'person'), wallet('dina', 'person')]
/** People come first here, to see that it doesn't go by the order. */
const all = [riski, cash, bca, visa, dina]

describe('the wallets a new transaction starts with', () => {
  it('are the last used one, and the first other one for a transfer', () => {
    expect(defaultWallets(all, { lastUsed: 'bca' })).toEqual({ from: 'bca', to: 'cash' })
    expect(defaultWallets(all, { lastUsed: 'cash' })).toEqual({ from: 'cash', to: 'bca' })
    // Nothing was used yet, or that one is gone or archived.
    for (const lastUsed of [undefined, 'gone', 'old']) expect(defaultWallets([wallet('old', 'bank', { archived: true }), ...all], { lastUsed })).toEqual({ from: 'cash', to: 'bca' })
  })

  it('are never a person by themselves (FR-11.4)', () => {
    expect(defaultWallets(all, { lastUsed: 'riski' })).toEqual({ from: 'cash', to: 'bca' })
    // With one wallet there is nowhere to transfer to, and that is better than money to somebody.
    expect(defaultWallets([riski, cash], { lastUsed: 'cash' })).toEqual({ from: 'cash', to: undefined })
    expect(defaultWallets([riski], {})).toEqual({ from: undefined, to: undefined })
  })

  it('are the ones a screen asks for, with the last used one on the other side of a person', () => {
    // Pinjamkan and Bayar utang, and Terima pembayaran and Pinjam.
    expect(defaultWallets(all, { lastUsed: 'bca', to: 'riski' })).toEqual({ from: 'bca', to: 'riski' })
    expect(defaultWallets(all, { lastUsed: 'bca', from: 'riski' })).toEqual({ from: 'riski', to: 'bca' })
    // From the page of a wallet.
    expect(defaultWallets(all, { lastUsed: 'bca', from: 'cash' })).toEqual({ from: 'cash', to: 'bca' })
    expect(defaultWallets(all, { lastUsed: 'bca', from: 'gone' })).toEqual({ from: 'bca', to: 'cash' })
  })

  it('are never the same one twice: a card is paid from another wallet, and not with a card', () => {
    expect(defaultWallets(all, { lastUsed: 'visa', to: 'visa' })).toEqual({ from: 'cash', to: 'visa' })
    expect(defaultWallets([visa, riski], { lastUsed: 'visa', to: 'visa' })).toEqual({ from: undefined, to: 'visa' })
  })
})

describe('the wallets when the type is changed (FR-11.4)', () => {
  const borrowed = { kind: 'transfer', from: 'riski', to: 'bca' } as const
  const paidByDina = { kind: 'expense', from: 'dina', to: 'cash' } as const

  it('stay as they were chosen, with their own type and when they are wallets of the user', () => {
    for (const isStored of [true, false]) {
      for (const chosen of [borrowed, paidByDina]) expect(walletsFor(chosen.kind, chosen, all, { isStored })).toBe(chosen)
      const own = { kind: 'transfer', from: 'bca', to: 'riski' } as const
      for (const kind of ['expense', 'income', 'transfer'] as const) expect(walletsFor(kind, own, all, { isStored })).toBe(own)
    }
  })

  it('have no person in a new entry: it is the own wallet of the transfer then, or the last used one', () => {
    for (const kind of ['expense', 'income'] as const) expect(walletsFor(kind, borrowed, all, { lastUsed: 'cash' })).toEqual({ from: 'bca', to: 'cash' })
    // The other wallet of an expense is only what a transfer would start with.
    expect(walletsFor('transfer', paidByDina, all, { lastUsed: 'bca' })).toEqual({ from: 'bca', to: 'cash' })
    expect(walletsFor('income', { kind: 'transfer', from: 'riski', to: 'dina' }, all, { lastUsed: 'bca' })).toEqual({ from: 'bca', to: 'cash' })
  })

  it('keep the person of a stored one, except for income that did not come from them', () => {
    expect(walletsFor('expense', borrowed, all, { isStored: true })).toBe(borrowed)
    expect(walletsFor('transfer', paidByDina, all, { isStored: true })).toBe(paidByDina)
    expect(walletsFor('income', borrowed, all, { isStored: true, lastUsed: 'cash' })).toEqual({ from: 'bca', to: 'cash' })
    // "Diikhlaskan": Dina is there again when the type goes to an expense and back.
    const letOff = { kind: 'income', from: 'dina', to: 'cash' } as const
    for (const kind of ['expense', 'income'] as const) expect(walletsFor(kind, letOff, all, { isStored: true })).toBe(letOff)
    // The money went into a wallet that is archived by now, and it still did.
    const old = wallet('old', 'bank', { archived: true })
    expect(walletsFor('income', { ...borrowed, to: 'old' }, [...all, old], { isStored: true, lastUsed: 'bca' })).toEqual({ from: 'old', to: 'cash' })
  })
})

describe('the wallets that are offered', () => {
  const ids = (wallets: Wallet[]) => wallets.map((w) => w.id)
  const archived = wallet('old', 'bank', { archived: true })
  const gone = wallet('gone', 'person', { archived: true })

  it('are the active ones, with the people at the end', () => {
    expect(ids(offeredWallets([...all, archived, gone], 'expense'))).toEqual(['cash', 'bca', 'visa', 'riski', 'dina'])
    expect(ids(offeredWallets([...all, archived, gone], 'transfer'))).toEqual(['cash', 'bca', 'visa', 'riski', 'dina'])
  })

  it('have no person for income and a refund, unless the transaction has one already', () => {
    for (const type of ['income', 'refund'] as const) {
      expect(ids(offeredWallets(all, type))).toEqual(['cash', 'bca', 'visa'])
      expect(ids(offeredWallets(all, type, ['riski']))).toEqual(['cash', 'bca', 'visa', 'riski'])
    }
  })

  it('have an archived one only where it is used', () => {
    expect(ids(offeredWallets([archived, ...all, gone], 'expense', ['old', 'gone']))).toEqual(['old', 'cash', 'bca', 'visa', 'riski', 'dina', 'gone'])
  })
})
