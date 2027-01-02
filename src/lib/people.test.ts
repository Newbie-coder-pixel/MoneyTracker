import { afterEach, describe, expect, it } from 'vitest'
import type { Wallet } from '../db/types'
import { setLang } from '../i18n'
import { moneyFor } from './money'
import { archivedText, debtDetail, debtText, debtTotals, goesPastDebt, inOrder, isInTotal, isPerson, owedTo, pastDebtText } from './people'

const wallet = (id: string, over: Partial<Wallet> = {}) => ({ id, name: id, type: 'person', includeInTotal: false, archived: false, ...over }) as Wallet
const [OPEN, CLOSED] = [moneyFor(false), moneyFor(true)]

afterEach(() => setLang('id'))

describe('a person', () => {
  it('is told apart from a wallet of the user by the type alone', () => {
    expect((['cash', 'ewallet', 'bank', 'credit', 'person'] as const).map((type) => isPerson({ type }))).toEqual([false, false, false, false, true])
    expect(isPerson(undefined)).toBe(false)
  })

  it('is never in the total, whatever a crafted file says', () => {
    expect(isInTotal(wallet('riski', { includeInTotal: true }))).toBe(false)
    expect(isInTotal(wallet('bca', { type: 'bank', includeInTotal: true }))).toBe(true)
    expect(isInTotal(wallet('visa', { type: 'credit', includeInTotal: true }))).toBe(true)
    expect(isInTotal(wallet('bca', { type: 'bank' }))).toBe(false)
    expect(isInTotal(wallet('bca', { type: 'bank', includeInTotal: true, archived: true }))).toBe(false)
  })

  it('has to be paid what the user owes, but not with "Bayar nanti" and not when archived', () => {
    expect([-50_000, 0, 30_000].map((balance) => owedTo(wallet('dina'), balance))).toEqual([50_000, 0, 0])
    expect(owedTo(wallet('dina', { payLater: true }), -50_000)).toBe(0)
    expect(owedTo(wallet('dina', { archived: true }), -50_000)).toBe(0)
    expect(owedTo(wallet('bca', { type: 'bank' }), -50_000)).toBe(0)
  })

  it('goes past the debt when it turns around, or when there was none', () => {
    const past = (before: number, after: number) => goesPastDebt(before, after)
    // The user pays back.
    expect([past(-400, -100), past(-400, 0), past(-400, 200), past(0, 300), past(100, 400)]).toEqual([false, false, true, true, false])
    // They pay back.
    expect([past(400, 100), past(400, 0), past(400, -200), past(0, -300), past(-100, -400)]).toEqual([false, false, true, true, false])
  })
})

describe('the list of people', () => {
  const people = [wallet('Zaki'), wallet('budi'), wallet('Dina'), wallet('Ani'), wallet('Riski')]
  const balances = new Map([['Zaki', 5_000], ['budi', 0], ['Dina', -50_000], ['Ani', -900_000], ['Riski', 300_000]])
  const names = (hidden: boolean) => inOrder(people, balances, hidden).map((p) => p.name)

  it('has who owes the user first, then whom the user owes, and the settled ones last', () => {
    expect(names(false)).toEqual(['Riski', 'Zaki', 'Ani', 'Dina', 'budi'])
  })

  it('is by name alone with the eye closed, because the order would say who owes whom', () => {
    expect(names(true)).toEqual(['Ani', 'budi', 'Dina', 'Riski', 'Zaki'])
    expect(people.map((p) => p.name)).toEqual(['Zaki', 'budi', 'Dina', 'Ani', 'Riski'])
  })

  it('adds up both directions on their own, for people who are not archived', () => {
    const all = [...people, wallet('old', { archived: true }), wallet('bca', { type: 'bank' })]
    expect(debtTotals(all, new Map([...balances, ['old', 7_000], ['bca', 1_000_000]]))).toEqual({ owedToMe: 305_000, iOwe: 950_000 })
    expect(debtTotals([], balances)).toEqual({ owedToMe: 0, iOwe: 0 })
  })
})

describe('what is owed, in words', () => {
  it('says who owes whom (example of the user)', () => {
    expect([300_000, -50_000, 0].map((balance) => debtText('Riski', balance, OPEN))).toEqual(['Riski berutang ke kamu Rp 300.000', 'Kamu berutang ke Riski Rp 50.000', 'Tidak ada utang dengan Riski'])
    expect([300_000, -50_000, 0].map((balance) => debtDetail(balance, OPEN))).toEqual(['berutang ke kamu Rp\u00a0300.000', 'kamu berutang Rp\u00a050.000', 'tidak ada utang'])
    setLang('en')
    expect([300_000, -50_000, 0].map((balance) => debtText('Riski', balance, OPEN))).toEqual(['Riski owes you Rp 300,000', 'You owe Riski Rp 50,000', 'All settled with Riski'])
  })

  it('says it before more is paid than is owed (example of the user)', () => {
    expect(pastDebtText('Riski', -100_000, 50_000, OPEN)).toBe('Lebih Rp 50.000. Setelah ini Riski berutang ke kamu Rp 50.000.')
    expect(pastDebtText('Riski', 100_000, -50_000, OPEN)).toBe('Lebih Rp 50.000. Setelah ini kamu berutang ke Riski Rp 50.000.')
    expect(pastDebtText('Riski', 0, 300_000, OPEN)).toBe('Setelah ini Riski berutang ke kamu Rp 300.000.')
    expect(pastDebtText('Riski', -100_000, 50_000, OPEN, true)).toBe('Bersama transaksi terjadwal, lebih Rp 50.000. Setelah semuanya Riski berutang ke kamu Rp 50.000.')
  })

  it('says it when someone who is archived is not settled any more', () => {
    expect(archivedText('Riski', 50_000, OPEN)).toBe('Riski sudah diarsipkan. Setelah ini Riski berutang ke kamu Rp 50.000.')
    expect(archivedText('Riski', -50_000, OPEN, true)).toBe('Riski sudah diarsipkan. Kamu berutang ke Riski Rp 50.000.')
  })

  it('is the same for every balance with the eye closed', () => {
    const texts = (balance: number) => [
      debtText('Riski', balance, CLOSED),
      debtDetail(balance, CLOSED),
      pastDebtText('Riski', -balance, balance, CLOSED),
      archivedText('Riski', balance, CLOSED),
    ]
    for (const balance of [-50_000, 300_000]) expect(texts(balance)).toEqual(['Riski Rp ••••••', 'Rp\u00a0••••••', 'Nominal ini lebih dari sisa utang dengan Riski.', 'Riski sudah diarsipkan, tapi belum lunas.'])
    expect(texts(0).slice(0, 2)).toEqual(['Riski Rp ••••••', 'Rp\u00a0••••••'])
  })
})
