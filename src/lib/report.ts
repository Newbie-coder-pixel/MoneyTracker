import type { DateKey, Transaction, TransactionType, Wallet } from '../db/types'
import { computeBalances, totalBalance } from './balance'
import { addDays, maxKey, minKey } from './dates'
import { filterTransactions, oldestFirst } from './filter'
import { isPerson } from './people'
import { balanceAsOf, summarizeRange, walletsInScope } from './periodSummary'
import { isScheduled } from './scheduled'
import { expenseByCategory, percentOf, percentText } from './stats'

/** What goes into a file: the transactions between two dates (both included), of one wallet or of all. */
export interface Selection {
  start: DateKey
  end: DateKey
  walletId?: string
}

/** The transactions of a selection, oldest first. A transfer belongs to both of its wallets, an admin fee to the wallet that paid it. */
export function selectTransactions(txs: Transaction[], { start, end, walletId }: Selection): Transaction[] {
  return filterTransactions(txs, { from: start, to: end, walletId }, () => undefined).sort(oldestFirst)
}

/**
 * The dates that leave nothing out: from the first opening date or transaction up to the last transaction, or
 * today. A person who owed nothing when they were added has no opening date to speak of (FR-11.2).
 */
export function allTime(wallets: Wallet[], txs: Transaction[], today: DateKey, walletId?: string): Pick<Selection, 'start' | 'end'> {
  const dates = [
    ...wallets.filter((w) => (!walletId || w.id === walletId) && (!isPerson(w) || w.initialBalance !== 0)).map((w) => w.initialDate),
    ...txs.filter((tx) => !walletId || tx.walletId === walletId || tx.toWalletId === walletId).map((tx) => tx.date),
  ]
  return { start: dates.reduce(minKey, today), end: dates.reduce(maxKey, today) }
}

/** The steps from the opening balance to the closing balance, in this order. */
export type LineKey =
  | 'opening'
  | 'income'
  | 'expense'
  | 'people'
  | 'transferIn'
  | 'transferOut'
  | 'walletsOpened'
  | 'adjustments'
  | 'refundsAbove'
  | 'outsideTotal'
  | 'beforeOpening'
  | 'closing'

/** Money out of the wallets in view, into them, or 0: from one of the user's own wallets to another, or from one person to another. */
export type Direction = -1 | 0 | 1

export interface ReportRow {
  tx: Transaction
  direction: Direction
  /** "Terjadwal": listed, but counted nowhere yet (FR-1.10). */
  scheduled: boolean
}

export interface Report {
  /** Signed: everything before the closing balance adds up to it. */
  lines: { key: LineKey; amount: number }[]
  /** The wallets behind the line `walletsOpened`. */
  opened: Wallet[]
  spending: { categoryId: string; amount: number; percent: string }[]
  /** The balances of today, whatever the period is. */
  balances: { wallet: Wallet; balance: number }[]
  /** Who owes what today: everyone who isn't settled, or the one person that is selected. */
  people: { person: Wallet; balance: number }[]
  /** "Saldo total" of Beranda; not there for one wallet. */
  total?: number
  rows: ReportRow[]
}

const add = (amounts: number[]) => amounts.reduce((sum, amount) => sum + amount, 0)

function directionOf(tx: Transaction, people: Set<string>, walletId?: string): Direction {
  switch (tx.type) {
    case 'expense':
      return -1
    case 'income':
    case 'refund':
      return 1
    case 'adjustment':
      return tx.amount < 0 ? -1 : 1
    case 'transfer': {
      if (walletId) return tx.toWalletId === walletId ? 1 : -1
      const [from, to] = [people.has(tx.walletId), people.has(tx.toWalletId ?? '')]
      return from === to ? 0 : from ? 1 : -1
    }
  }
}

/**
 * The content of the PDF report (FR-9.8). Opening balance, income, expense and closing balance are
 * those of Riwayat, spending is that of Statistik and the balances are those of Beranda. Riwayat
 * has one line for all other causes; here each has its own, so that a reader can follow the sum.
 * The report of one person is like that of a wallet: what they owed, what went to them and what came back.
 */
export function buildReport(wallets: Wallet[], txs: Transaction[], selection: Selection, today: DateKey): Report {
  const { start, end, walletId } = selection
  const { opening, income, expense, people, closing } = summarizeRange(wallets, txs, selection, today, walletId)
  const everyone = wallets.filter(isPerson)
  const ids = new Set(everyone.map((person) => person.id))
  const ofPerson = !!walletId && ids.has(walletId)
  const rows = selectTransactions(txs, selection).map((tx) => ({ tx, direction: directionOf(tx, ids, walletId), scheduled: isScheduled(tx, today) }))
  const amountOf = (among: ReportRow[], type: TransactionType, direction?: Direction) =>
    add(among.filter((r) => r.tx.type === type && (direction === undefined || r.direction === direction)).map((r) => r.tx.amount))
  const counted = rows.filter((row) => !row.scheduled)
  // Whatever has to do with a person is in the line `people`, and in no other besides income and expense.
  const isOwn = ({ walletId: from, toWalletId: to = '' }: Transaction) => ofPerson || !(ids.has(from) || ids.has(to))
  const own = counted.filter((row) => isOwn(row.tx))

  const inView = wallets.filter((w) => (walletId ? w.id === walletId : !isPerson(w)))
  const opened = inView.filter((w) => w.initialDate >= start && w.initialDate <= end)
  // Income and expense are those of all wallets, but the balances only those of the wallets in the total.
  const inTotal = new Set(walletsInScope(inView, walletId))
  const outside = inView.filter((w) => !inTotal.has(w))
  const ownTxs = txs.filter(isOwn)
  const causes: Partial<Record<LineKey, number>> = {
    people: ofPerson ? 0 : people,
    transferIn: amountOf(own, 'transfer', 1),
    transferOut: 0 - amountOf(own, 'transfer', -1),
    walletsOpened: add(opened.map((w) => w.initialBalance)),
    adjustments: amountOf(own, 'adjustment'),
    // Spending is never below 0 in a category, so it doesn't have all of a refund in it when less was spent there.
    refundsAbove: expense - (amountOf(counted, 'expense') - amountOf(counted, 'refund')),
    outsideTotal: balanceAsOf(outside, ownTxs, addDays(start, -1), today) - balanceAsOf(outside, ownTxs, end, today),
  }
  // The rest: transactions from before the opening balance of their wallet, which has them in it already.
  causes.beforeOpening = closing - opening - income + expense - add(Object.values(causes))

  const always: LineKey[] = walletId ? ['transferIn', 'transferOut'] : []
  if (opened.length) always.push('walletsOpened')
  const steps = (Object.entries(causes) as [LineKey, number][]).map(([key, amount]) => ({ key, amount }))

  const balances = computeBalances(wallets, txs, today)
  const balanceOf = (wallet: Wallet) => balances.get(wallet.id) ?? 0
  const spending = expenseByCategory(txs, selection, today, { walletId })
  return {
    lines: [
      { key: 'opening', amount: opening },
      { key: 'income', amount: income },
      { key: 'expense', amount: 0 - expense },
      ...steps.filter((line) => line.amount !== 0 || always.includes(line.key)),
      { key: 'closing', amount: closing },
    ],
    opened,
    spending: spending.map((row) => ({ ...row, percent: percentText(percentOf(row.amount, expense), row.amount) })),
    balances: inView
      .filter((w) => !isPerson(w))
      .map((wallet) => ({ wallet, balance: balanceOf(wallet) }))
      .filter(({ wallet, balance }) => walletId || !wallet.archived || balance !== 0),
    people: everyone.map((person) => ({ person, balance: balanceOf(person) })).filter(({ person, balance }) => (walletId ? person.id === walletId : balance !== 0)),
    total: walletId ? undefined : totalBalance(wallets, balances),
    rows,
  }
}
