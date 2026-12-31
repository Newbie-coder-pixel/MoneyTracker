import type { DateKey, Transaction, TransactionType, Wallet } from '../db/types'
import { computeBalances, totalBalance } from './balance'
import { addDays, maxKey, minKey } from './dates'
import { filterTransactions, oldestFirst } from './filter'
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

/** The dates that leave nothing out: from the first opening date or transaction up to the last transaction, or today. */
export function allTime(wallets: Wallet[], txs: Transaction[], today: DateKey, walletId?: string): Pick<Selection, 'start' | 'end'> {
  const dates = [
    ...walletsInView(wallets, walletId).map((w) => w.initialDate),
    ...txs.filter((tx) => !walletId || tx.walletId === walletId || tx.toWalletId === walletId).map((tx) => tx.date),
  ]
  return { start: dates.reduce(minKey, today), end: dates.reduce(maxKey, today) }
}

/** The steps from the opening balance to the closing balance, in this order. */
export type LineKey =
  | 'opening'
  | 'income'
  | 'expense'
  | 'transferIn'
  | 'transferOut'
  | 'walletsOpened'
  | 'adjustments'
  | 'refundsAbove'
  | 'outsideTotal'
  | 'beforeOpening'
  | 'closing'

/** Money out of the wallets in view, into them, or 0: from one of the user's own wallets to another. */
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
  /** "Saldo total" of Beranda; not there for one wallet. */
  total?: number
  rows: ReportRow[]
}

const walletsInView = (wallets: Wallet[], walletId?: string) => (walletId ? wallets.filter((w) => w.id === walletId) : wallets)
const add = (amounts: number[]) => amounts.reduce((sum, amount) => sum + amount, 0)

function directionOf(tx: Transaction, walletId?: string): Direction {
  switch (tx.type) {
    case 'expense':
      return -1
    case 'income':
    case 'refund':
      return 1
    case 'adjustment':
      return tx.amount < 0 ? -1 : 1
    case 'transfer':
      return !walletId ? 0 : tx.toWalletId === walletId ? 1 : -1
  }
}

/**
 * The content of the PDF report (FR-9.8). Opening balance, income, expense and closing balance are
 * those of Riwayat, spending is that of Statistik and the balances are those of Beranda. Riwayat
 * has one line for all other causes; here each has its own, so that a reader can follow the sum.
 */
export function buildReport(wallets: Wallet[], txs: Transaction[], selection: Selection, today: DateKey): Report {
  const { start, end, walletId } = selection
  const { opening, income, expense, other, closing } = summarizeRange(wallets, txs, selection, today, walletId)
  const rows = selectTransactions(txs, selection).map((tx) => ({ tx, direction: directionOf(tx, walletId), scheduled: isScheduled(tx, today) }))
  const amountOf = (type: TransactionType, direction?: Direction) =>
    add(rows.filter((r) => !r.scheduled && r.tx.type === type && (direction === undefined || r.direction === direction)).map((r) => r.tx.amount))

  const inView = walletsInView(wallets, walletId)
  const opened = inView.filter((w) => w.initialDate >= start && w.initialDate <= end)
  // Income and expense are those of all wallets, but the balances only those of the wallets in the total.
  const inTotal = new Set(walletsInScope(inView, walletId))
  const outside = inView.filter((w) => !inTotal.has(w))
  const causes: Partial<Record<LineKey, number>> = {
    transferIn: amountOf('transfer', 1),
    transferOut: 0 - amountOf('transfer', -1),
    walletsOpened: add(opened.map((w) => w.initialBalance)),
    adjustments: amountOf('adjustment'),
    // Spending is never below 0 in a category, so it doesn't have all of a refund in it when less was spent there.
    refundsAbove: expense - (amountOf('expense') - amountOf('refund')),
    outsideTotal: balanceAsOf(outside, txs, addDays(start, -1), today) - balanceAsOf(outside, txs, end, today),
  }
  // The rest: transactions from before the opening balance of their wallet, which has them in it already.
  causes.beforeOpening = other - add(Object.values(causes))

  const always: LineKey[] = walletId ? ['transferIn', 'transferOut'] : []
  if (opened.length) always.push('walletsOpened')
  const steps = (Object.entries(causes) as [LineKey, number][]).map(([key, amount]) => ({ key, amount }))

  const balances = computeBalances(wallets, txs, today)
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
    balances: inView.map((wallet) => ({ wallet, balance: balances.get(wallet.id) ?? 0 })).filter(({ wallet, balance }) => walletId || !wallet.archived || balance !== 0),
    total: walletId ? undefined : totalBalance(wallets, balances),
    rows,
  }
}
