import { describe, expect, it } from 'vitest'
import type { Wallet } from '../../db/types'
import { moneyFor } from '../../lib/money'
import { balanceShown, walletOptions } from './walletOptions'

const wallet = (id: string, type: Wallet['type'] = 'bank') => ({ id, name: id, type, color: `#${id}` }) as Wallet
const wallets = [wallet('Riski', 'person'), wallet('BCA'), wallet('Dina', 'person'), wallet('Cash', 'cash')]
const balances = new Map([['BCA', 800_000], ['Riski', 300_000], ['Dina', -50_000]])

describe('the choices of a list of wallets (FR-11.4)', () => {
  it('have the people last, under a heading of their own', () => {
    expect(walletOptions(wallets, 'Orang')).toEqual([
      { value: 'BCA', label: 'BCA', color: '#BCA' },
      { value: 'Cash', label: 'Cash', color: '#Cash' },
      { value: 'Riski', label: 'Riski', color: '#Riski', group: 'Orang' },
      { value: 'Dina', label: 'Dina', color: '#Dina', group: 'Orang' },
    ])
  })

  it('say what is in a wallet beside its name, and who owes whom below it', () => {
    const shown = (hidden: boolean) => walletOptions(wallets, 'Orang', balanceShown(balances, moneyFor(hidden))).map(({ detail, below }) => [detail, below])
    expect(shown(false)).toEqual([
      ['Rp 800.000', undefined],
      ['Rp 0', undefined],
      [undefined, 'berutang ke kamu Rp\u00a0300.000'],
      [undefined, 'kamu berutang Rp\u00a050.000'],
    ])
    expect(shown(true).slice(2)).toEqual([[undefined, 'Rp\u00a0••••••'], [undefined, 'Rp\u00a0••••••']])
  })
})
