import { describe, expect, it } from 'vitest'
import type { Transaction, Wallet } from '../db/types'
import { computeBalances, totalBalance } from './balance'
import { addDays } from './dates'
import { balanceAsOf, summarizeRange } from './periodSummary'
import { allTime, buildReport, selectTransactions, type LineKey, type Report } from './report'
import { expenseByCategory } from './stats'

const wallet = (id: string, initialBalance: number, initialDate = '2026-10-01', extra: Partial<Wallet> = {}): Wallet => ({
  id,
  name: id,
  type: 'bank',
  color: '#000000',
  icon: 'wallet',
  initialBalance,
  initialDate,
  includeInTotal: true,
  archived: false,
  order: 0,
  createdAt: 0,
  ...extra,
})

let made = 0
const tx = (type: Transaction['type'], amount: number, walletId: string, date: string, extra: Partial<Transaction> = {}): Transaction => ({
  id: `tx-${++made}`,
  type,
  amount,
  walletId,
  date,
  time: '12:00',
  note: '',
  createdAt: made,
  updatedAt: made,
  ...(type === 'expense' || type === 'refund' ? { categoryId: 'food' } : type === 'income' ? { categoryId: 'salary' } : {}),
  ...extra,
})

const december = { start: '2026-12-01', end: '2026-12-31' }
const today = '2026-12-31'
const lines = (report: Report) => Object.fromEntries(report.lines.map((line) => [line.key, line.amount]))
const keys = (report: Report) => report.lines.map((line) => line.key)
const sumOfSteps = (report: Report) => report.lines.filter((line) => line.key !== 'closing').reduce((sum, line) => sum + line.amount, 0)

describe('the lines from the opening to the closing balance (FR-9.8)', () => {
  const wallets = [wallet('bca', 2_000_000), wallet('gopay', 100_000)]
  const txs = [
    tx('income', 5_000_000, 'bca', '2026-11-30'),
    tx('income', 6_000_000, 'bca', '2026-12-01'),
    tx('expense', 750_000, 'bca', '2026-12-03'),
    tx('refund', 50_000, 'bca', '2026-12-04'),
    tx('transfer', 400_000, 'bca', '2026-12-05', { id: 'top-up', toWalletId: 'gopay' }),
    tx('expense', 2_500, 'bca', '2026-12-05', { categoryId: 'cat-admin-fee', linkedId: 'top-up' }),
    tx('expense', 30_000, 'gopay', '2026-12-06'),
    tx('transfer', 20_000, 'gopay', '2026-12-07', { toWalletId: 'bca' }),
  ]

  it('needs no more than income and expense for all wallets: a transfer between them changes nothing', () => {
    expect(buildReport(wallets, txs, december, today).lines).toEqual([
      { key: 'opening', amount: 7_100_000 },
      { key: 'income', amount: 6_000_000 },
      { key: 'expense', amount: -732_500 },
      { key: 'closing', amount: 12_367_500 },
    ])
  })

  it('shows transfers as money in or out of the one wallet that is selected', () => {
    expect(buildReport(wallets, txs, { ...december, walletId: 'bca' }, today).lines).toEqual([
      { key: 'opening', amount: 7_000_000 },
      { key: 'income', amount: 6_000_000 },
      { key: 'expense', amount: -702_500 },
      { key: 'transferIn', amount: 20_000 },
      { key: 'transferOut', amount: -400_000 },
      { key: 'closing', amount: 11_917_500 },
    ])
    expect(buildReport(wallets, txs, { ...december, walletId: 'gopay' }, today).lines).toEqual([
      { key: 'opening', amount: 100_000 },
      { key: 'income', amount: 0 },
      { key: 'expense', amount: -30_000 },
      { key: 'transferIn', amount: 400_000 },
      { key: 'transferOut', amount: -20_000 },
      { key: 'closing', amount: 450_000 },
    ])
  })

  it('gives a wallet opened in the period a line of its own, and keeps "adjustments" for adjustments only', () => {
    const opened = [...wallets, wallet('dana', 300_000, '2026-12-10'), wallet('card', -500_000, '2026-12-31', { type: 'credit' })]
    const report = buildReport(opened, txs, december, today)
    expect(lines(report)).toEqual({ opening: 7_100_000, income: 6_000_000, expense: -732_500, walletsOpened: -200_000, closing: 12_167_500 })
    expect(report.opened.map((w) => w.id)).toEqual(['dana', 'card'])

    const adjusted = [...txs, tx('adjustment', -15_000, 'gopay', '2026-12-20'), tx('adjustment', 5_000, 'bca', '2026-12-21')]
    expect(lines(buildReport(opened, adjusted, december, today))).toMatchObject({ walletsOpened: -200_000, adjustments: -10_000, closing: 12_157_500 })
    // Two that cancel out are nothing to show.
    expect(keys(buildReport(wallets, [...txs, tx('adjustment', -5_000, 'bca', '2026-12-20'), tx('adjustment', 5_000, 'bca', '2026-12-21')], december, today))).toEqual(['opening', 'income', 'expense', 'closing'])
  })

  it('names a wallet that was opened with nothing in it too, but only in the period it was opened', () => {
    const opened = [...wallets, wallet('new', 0, '2026-12-10')]
    expect(lines(buildReport(opened, txs, december, today)).walletsOpened).toBe(0)
    expect(keys(buildReport(opened, txs, { start: '2026-12-11', end: '2026-12-31' }, today))).not.toContain('walletsOpened')
    expect(keys(buildReport(opened, txs, { ...december, walletId: 'bca' }, today))).not.toContain('walletsOpened')
  })

  it('says how much more was refunded than spent, which "pengeluaran" leaves out', () => {
    // Bought in November, paid back in December.
    const late = [tx('expense', 300_000, 'bca', '2026-11-20'), tx('refund', 300_000, 'bca', '2026-12-02'), tx('expense', 40_000, 'bca', '2026-12-03', { categoryId: 'bills' })]
    expect(lines(buildReport(wallets, late, december, today))).toEqual({ opening: 1_800_000, income: 0, expense: -40_000, refundsAbove: 300_000, closing: 2_060_000 })
  })

  it('takes out what happened in wallets that are not part of the total', () => {
    const more = [...wallets, wallet('savings', 9_000_000, '2026-10-01', { includeInTotal: false }), wallet('old', 50_000, '2026-10-01', { archived: true })]
    const moved = [
      tx('transfer', 500_000, 'bca', '2026-12-02', { toWalletId: 'savings' }),
      tx('income', 25_000, 'savings', '2026-12-31'),
      // Emptied and archived within the period: 50.000 more in the total than before.
      tx('expense', 20_000, 'old', '2026-12-03'),
      tx('transfer', 30_000, 'old', '2026-12-04', { toWalletId: 'bca' }),
    ]
    expect(lines(buildReport(more, moved, december, today))).toEqual({ opening: 2_100_000, income: 25_000, expense: -20_000, outsideTotal: -475_000, closing: 1_630_000 })
    // On its own it is a wallet like any other.
    expect(lines(buildReport(more, moved, { ...december, walletId: 'savings' }, today))).toEqual({ opening: 9_000_000, income: 25_000, expense: 0, transferIn: 500_000, transferOut: 0, closing: 9_525_000 })
  })

  it('takes out what is dated before the opening balance of its wallet, because that has it in it already', () => {
    const later = [wallet('bca', 2_000_000), wallet('dana', 300_000, '2026-12-10')]
    const early = [tx('expense', 45_000, 'dana', '2026-12-05'), tx('transfer', 100_000, 'bca', '2026-12-06', { toWalletId: 'dana' })]
    expect(lines(buildReport(later, early, december, today))).toEqual({ opening: 2_000_000, income: 0, expense: -45_000, walletsOpened: 300_000, beforeOpening: -55_000, closing: 2_200_000 })
    expect(lines(buildReport(later, early, { ...december, walletId: 'dana' }, today))).toEqual({
      opening: 0,
      income: 0,
      expense: -45_000,
      transferIn: 100_000,
      transferOut: 0,
      walletsOpened: 300_000,
      beforeOpening: -55_000,
      closing: 300_000,
    })
  })

  it('counts nothing of a transaction dated after today, but lists it', () => {
    const planned = [...txs, tx('expense', 900_000, 'bca', '2026-12-31'), tx('transfer', 100_000, 'bca', '2026-12-31', { toWalletId: 'gopay' })]
    for (const walletId of [undefined, 'bca', 'gopay']) {
      const before = buildReport(wallets, txs, { ...december, walletId }, '2026-12-30')
      const report = buildReport(wallets, planned, { ...december, walletId }, '2026-12-30')
      expect(report.lines).toEqual(before.lines)
      expect(report.spending).toEqual(before.spending)
      expect(report.balances).toEqual(before.balances)
      const scheduled = report.rows.filter((row) => row.scheduled).map((row) => [row.tx.amount, row.direction])
      expect(scheduled).toEqual({ all: [[900_000, -1], [100_000, 0]], bca: [[900_000, -1], [100_000, -1]], gopay: [[100_000, 1]] }[walletId ?? 'all'])
    }
  })

  it('starts from nothing for all time', () => {
    const range = allTime(wallets, txs, today)
    expect(range).toEqual({ start: '2026-10-01', end: '2026-12-31' })
    expect(lines(buildReport(wallets, txs, range, today))).toEqual({ opening: 0, income: 11_000_000, expense: -732_500, walletsOpened: 2_100_000, closing: 12_367_500 })
  })
})

describe('with people (FR-11.7)', () => {
  const person = (id: string, initialBalance = 0, initialDate = '2000-01-01', extra: Partial<Wallet> = {}) => wallet(id, initialBalance, initialDate, { type: 'person', includeInTotal: false, ...extra })
  const wallets = [wallet('bca', 1_000_000), person('riski'), person('dina')]
  const between = (amount: number, walletId: string, toWalletId: string, date: string) => tx('transfer', amount, walletId, date, { toWalletId })
  // The example of the user: lent, a part paid back, a lunch that somebody else paid, and the rest let off.
  const txs = [between(300_000, 'bca', 'riski', '2026-12-02'), between(100_000, 'riski', 'bca', '2026-12-10'), tx('expense', 50_000, 'dina', '2026-12-11'), tx('expense', 200_000, 'riski', '2026-12-20', { categoryId: 'gifts' })]
  const ofPeople = (report: Report) => report.people.map((row) => [row.person.id, row.balance])

  it('has a line of its own for what they did to the balance, between all wallets and for one of them', () => {
    const report = buildReport(wallets, txs, december, today)
    expect(lines(report)).toEqual({ opening: 1_000_000, income: 0, expense: -250_000, people: 50_000, closing: 800_000 })
    expect(report).toMatchObject({ total: 800_000, balances: [{ wallet: { id: 'bca' }, balance: 800_000 }] })
    expect(lines(buildReport(wallets, txs, { ...december, walletId: 'bca' }, today))).toEqual({ opening: 1_000_000, income: 0, expense: 0, transferIn: 0, transferOut: 0, people: -200_000, closing: 800_000 })
    // Not in a period in which nothing of it happened.
    expect(keys(buildReport(wallets, txs, { start: '2026-12-21', end: '2026-12-31' }, today))).toEqual(['opening', 'income', 'expense', 'closing'])
  })

  it('says who owes what today, without those who are settled', () => {
    expect(ofPeople(buildReport(wallets, txs, december, today))).toEqual([['dina', -50_000]])
    expect(ofPeople(buildReport(wallets, txs, december, '2026-12-15'))).toEqual([['riski', 200_000], ['dina', -50_000]])
    // Like the balances, they are left out of the report of one wallet.
    expect(ofPeople(buildReport(wallets, txs, { ...december, walletId: 'bca' }, today))).toEqual([])
    // Archived with a debt, from a transaction that was deleted later.
    expect(ofPeople(buildReport([...wallets, person('adi', 20_000, '2026-10-01', { archived: true })], txs, december, today))).toEqual([['dina', -50_000], ['adi', 20_000]])
  })

  it('is the whole story of one person when that one is selected', () => {
    const riski = buildReport(wallets, txs, { ...december, walletId: 'riski' }, today)
    expect(lines(riski)).toEqual({ opening: 0, income: 0, expense: -200_000, transferIn: 300_000, transferOut: -100_000, closing: 0 })
    expect(riski.rows.map((row) => row.direction)).toEqual([1, -1, -1])
    expect(riski).toMatchObject({ balances: [], people: [{ person: { id: 'riski' }, balance: 0 }], total: undefined })
    const dina = buildReport([...wallets.slice(0, 2), person('dina', -30_000, '2026-12-05')], txs, { ...december, walletId: 'dina' }, today)
    expect(lines(dina)).toEqual({ opening: 0, income: 0, expense: -50_000, transferIn: 0, transferOut: 0, walletsOpened: -30_000, closing: -80_000 })
  })

  it('has money to a person as money out, and from one as money in', () => {
    const rows = [...txs, between(10_000, 'riski', 'dina', '2026-12-21')]
    expect(buildReport(wallets, rows, december, today).rows.map((row) => row.direction)).toEqual([-1, 1, -1, -1, 0])
    // One person paying another moves no money of the user.
    expect(lines(buildReport(wallets, rows, december, today))).toMatchObject({ people: 50_000, closing: 800_000 })
  })

  it('leaves them out of the wallets that were opened, and of those outside the total', () => {
    const savings = wallet('savings', 2_000_000, '2026-10-01', { includeInTotal: false })
    const more = [...wallets, savings, person('adi', 75_000, '2026-12-05')]
    const report = buildReport(more, [...txs, between(40_000, 'savings', 'adi', '2026-12-06')], december, today)
    expect(lines(report)).toEqual({ opening: 1_000_000, income: 0, expense: -250_000, people: 50_000, closing: 800_000 })
    expect(report.opened).toEqual([])
    expect(ofPeople(report)).toEqual([['dina', -50_000], ['adi', 115_000]])
  })

  it('does not go back to the year 2000 for all time, unless there was a debt then', () => {
    expect(allTime(wallets, txs, today)).toEqual({ start: '2026-10-01', end: today })
    expect(allTime(wallets, txs, today, 'riski')).toEqual({ start: '2026-12-02', end: today })
    expect(allTime(wallets, [], today, 'riski')).toEqual({ start: today, end: today })
    expect(allTime([...wallets, person('adi', 75_000, '2026-08-17')], txs, today)).toEqual({ start: '2026-08-17', end: today })
  })
})

describe('any data', () => {
  /** The same numbers on every run. */
  const random = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0
    let n = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n
    return ((n ^ (n >>> 14)) >>> 0) / 4_294_967_296
  }

  it('adds up, with the numbers of Riwayat, Statistik and Beranda', () => {
    const seen = new Set<LineKey>()
    for (let seed = 1; seed <= 150; seed++) {
      const next = random(seed)
      const pick = <T>(all: readonly T[]) => all[Math.floor(next() * all.length)]
      const day = () => addDays('2026-10-15', Math.floor(next() * 90))
      const wallets = Array.from({ length: 1 + Math.floor(next() * 5) }, (_, i) =>
        wallet(`w${i}`, Math.floor(next() * 3_000_000) - 500_000, next() < 0.5 ? '2026-10-01' : day(), { includeInTotal: next() < 0.8, archived: next() < 0.2 }),
      )
      // Every second time with one or two people, who may have owed something before.
      for (let i = 0; seed % 2 && i < 1 + Math.floor(next() * 2); i++) {
        const before = next() < 0.5
        wallets.push(wallet(`p${i}`, before ? Math.floor(next() * 800_000) - 400_000 : 0, before ? day() : '2000-01-01', { type: 'person', includeInTotal: next() < 0.2, archived: next() < 0.2 }))
      }
      const isPerson = (id?: string) => !!id?.startsWith('p')
      const ids = wallets.map((w) => w.id)
      const txs = Array.from({ length: 40 }, () => {
        const type = pick(['expense', 'expense', 'expense', 'income', 'refund', 'adjustment', 'transfer'] as const)
        const [from, to] = [pick(ids), pick(ids)]
        const amount = 1 + Math.floor(next() * 900_000)
        if (type === 'transfer' && from !== to) return tx('transfer', amount, from, day(), { toWalletId: to })
        if (type === 'adjustment') return tx('adjustment', next() < 0.5 ? -amount : amount, from, day())
        return tx(type === 'transfer' ? 'expense' : type, amount, from, day(), type === 'income' ? {} : { categoryId: pick(['food', 'bills', 'fun']) })
      })
      const now = day()
      for (const walletId of [undefined, ...ids]) {
        for (const range of [{ start: '2026-11-01', end: '2026-11-30' }, { start: now, end: now }, allTime(wallets, txs, now, walletId)]) {
          const report = buildReport(wallets, txs, { ...range, walletId }, now)
          const where = `seed ${seed}, ${walletId ?? 'all wallets'}, ${range.start} – ${range.end}, today ${now}`
          const riwayat = summarizeRange(wallets, txs, range, now, walletId)
          expect(sumOfSteps(report), where).toBe(riwayat.closing)
          expect(lines(report), where).toMatchObject({ opening: riwayat.opening, income: riwayat.income, expense: 0 - riwayat.expense, closing: riwayat.closing })

          const statistik = expenseByCategory(txs, range, now, { walletId })
          expect(report.spending.map(({ categoryId, amount }) => ({ categoryId, amount })), where).toEqual(statistik)
          expect(report.spending.reduce((sum, row) => sum + row.amount, 0), where).toBe(riwayat.expense)

          const balances = computeBalances(wallets, txs, now)
          for (const { wallet: w, balance } of report.balances) expect(balance, where).toBe(balances.get(w.id))
          for (const { person: p, balance } of report.people) expect(balance, where).toBe(balances.get(p.id))
          expect([report.balances.some((row) => isPerson(row.wallet.id)), report.people.some((row) => !isPerson(row.person.id))], where).toEqual([false, false])
          expect(report.total, where).toBe(walletId ? undefined : totalBalance(wallets, balances))

          // The line that is worked out as "the rest" is what its name says: what is dated before the opening balance of its wallet.
          // With people that is in their own line, which has only what moved money. The report of one person has no such line.
          expect(lines(report).people ?? 0, where).toBe(isPerson(walletId) ? 0 : riwayat.people)
          const own = report.rows.filter(({ tx: { walletId: from, toWalletId: to } }) => isPerson(walletId) || !(isPerson(from) || isPerson(to)))
          const early = own.filter((row) => !row.scheduled).flatMap(({ tx: { type, amount, date, walletId: from, toWalletId: to } }) => {
            const sides = type === 'transfer' ? [[from, -amount], [to, amount]] as const : [[from, type === 'expense' ? -amount : amount]] as const
            return sides.filter(([id]) => (!walletId || id === walletId) && date < wallets.find((w) => w.id === id)!.initialDate).map(([, change]) => change)
          })
          expect(lines(report).beforeOpening ?? 0, where).toBe(0 - early.reduce((sum, change) => sum + change, 0))

          for (const { key, amount } of report.lines) {
            seen.add(key)
            if (key === 'transferIn' || key === 'transferOut') expect(walletId, where).toBeDefined()
            else if (!['opening', 'income', 'expense', 'walletsOpened', 'closing'].includes(key)) expect(amount, where).not.toBe(0)
          }
        }
        const everything = buildReport(wallets, txs, { ...allTime(wallets, txs, now, walletId), walletId }, now)
        expect(lines(everything).opening).toBe(0)
        expect(everything.rows).toHaveLength(txs.filter((t) => !walletId || t.walletId === walletId || t.toWalletId === walletId).length)
      }
    }
    // Every kind of line has been in it.
    expect([...seen].sort()).toEqual(['adjustments', 'beforeOpening', 'closing', 'expense', 'income', 'opening', 'outsideTotal', 'people', 'refundsAbove', 'transferIn', 'transferOut', 'walletsOpened'])
  })

  it('still adds up with a year that no form accepts any more', () => {
    const wallets = [wallet('bca', 2_000_000)]
    const txs = [tx('expense', 10_000, 'bca', '0202-12-04'), tx('income', 70_000, 'bca', '2026-12-04')]
    const report = buildReport(wallets, txs, allTime(wallets, txs, today), today)
    expect(sumOfSteps(report)).toBe(2_070_000)
    expect(lines(report).closing).toBe(2_070_000)
  })
})

describe('the balances of today', () => {
  const wallets = [
    wallet('bca', 1_000_000),
    wallet('savings', 5_000_000, '2026-10-01', { includeInTotal: false }),
    wallet('emptied', 0, '2026-10-01', { archived: true }),
    wallet('left', 25_000, '2026-10-01', { archived: true }),
    wallet('empty', 0),
  ]
  const txs = [tx('income', 100_000, 'bca', '2026-12-15')]
  const shown = (report: Report) => report.balances.map((row) => [row.wallet.id, row.balance])

  it('are of today, whatever the period, and leave out an archived wallet with nothing in it', () => {
    const november = buildReport(wallets, txs, { start: '2026-11-01', end: '2026-11-30' }, today)
    expect(shown(november)).toEqual([['bca', 1_100_000], ['savings', 5_000_000], ['left', 25_000], ['empty', 0]])
    expect(november.total).toBe(1_100_000)
    expect(lines(november).closing).toBe(balanceAsOf([wallets[0], wallets[4]], txs, '2026-11-30', today))
  })

  it('are of the selected wallet only, also when that is an archived one', () => {
    const report = buildReport(wallets, txs, { ...december, walletId: 'emptied' }, today)
    expect(shown(report)).toEqual([['emptied', 0]])
    expect(report.total).toBeUndefined()
  })
})

describe('spending per category', () => {
  it('has the percentages of Statistik', () => {
    const txs = [
      tx('expense', 100_000, 'bca', '2026-12-01'),
      tx('expense', 199_000, 'bca', '2026-12-02', { categoryId: 'bills' }),
      tx('expense', 1_000, 'bca', '2026-12-03', { categoryId: 'fun' }),
    ]
    expect(buildReport([wallet('bca', 0)], txs, december, today).spending).toEqual([
      { categoryId: 'bills', amount: 199_000, percent: '66%' },
      { categoryId: 'food', amount: 100_000, percent: '33%' },
      { categoryId: 'fun', amount: 1_000, percent: '<1%' },
    ])
    expect(buildReport([wallet('bca', 0)], [], december, today).spending).toEqual([])
  })
})

describe('selectTransactions (FR-9.3, FR-9.8)', () => {
  const txs = [
    tx('transfer', 100_000, 'bca', '2026-12-05', { id: 'out', toWalletId: 'gopay', time: '08:00' }),
    tx('expense', 2_500, 'bca', '2026-12-05', { id: 'fee', linkedId: 'out', time: '08:00' }),
    tx('expense', 10_000, 'cash', '2026-12-01', { id: 'cash' }),
    tx('transfer', 50_000, 'gopay', '2026-12-04', { id: 'back', toWalletId: 'bca' }),
    tx('expense', 5_000, 'bca', '2026-11-30', { id: 'november' }),
    tx('expense', 5_000, 'bca', '2026-12-31', { id: 'last day' }),
  ]
  const ids = (walletId?: string) => selectTransactions(txs, { ...december, walletId }).map((t) => t.id)

  it('takes the transfers from and to a wallet, and the admin fee with the wallet that paid it, oldest first', () => {
    expect(ids()).toEqual(['cash', 'back', 'out', 'fee', 'last day'])
    expect(ids('bca')).toEqual(['back', 'out', 'fee', 'last day'])
    expect(ids('gopay')).toEqual(['back', 'out'])
    expect(ids('nowhere')).toEqual([])
  })
})

describe('allTime', () => {
  it('reaches from the first opening date or transaction to the last one, or to today', () => {
    const wallets = [wallet('bca', 0, '2026-10-05'), wallet('cash', 0, '2026-11-01')]
    const txs = [tx('expense', 1, 'cash', '2026-10-20'), tx('transfer', 1, 'bca', '2027-01-15', { toWalletId: 'cash' }), tx('expense', 1, 'bca', '2026-10-01')]
    expect(allTime(wallets, txs, today)).toEqual({ start: '2026-10-01', end: '2027-01-15' })
    expect(allTime(wallets, txs, today, 'cash')).toEqual({ start: '2026-10-20', end: '2027-01-15' })
    expect(allTime(wallets, [], today, 'cash')).toEqual({ start: '2026-11-01', end: today })
    expect(allTime([], [], today)).toEqual({ start: today, end: today })
  })
})
