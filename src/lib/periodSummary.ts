import type { DateKey, Transaction, Wallet } from '../db/types'
import { computeBalances } from './balance'
import { addDays } from './dates'

type SummaryTx = Pick<Transaction, 'type' | 'amount' | 'walletId' | 'toWalletId' | 'date'>
type SummaryWallet = Pick<Wallet, 'id' | 'initialBalance' | 'initialDate' | 'includeInTotal' | 'archived'>

export interface RangeSummary {
  /** Balance at the end of the day before the range starts. */
  opening: number
  income: number
  /** Expenses minus refunds, never below 0 (same as the Riwayat totals). */
  expense: number
  /**
   * Everything else that moved the balance: Sesuaikan Saldo, wallets opened during
   * the range, transfers to/from wallets outside the scope. Makes the card add up:
   * opening + income − expense + other = closing.
   */
  other: number
  /** Balance at the end of the range's last day. */
  closing: number
}

/**
 * Wallets in scope: one wallet when filtered, otherwise the same set as Saldo total
 * on Beranda (included in total, not archived).
 */
function scope(wallets: SummaryWallet[], walletId?: string): SummaryWallet[] {
  return walletId ? wallets.filter((w) => w.id === walletId) : wallets.filter((w) => w.includeInTotal && !w.archived)
}

/** Combined balance of the given wallets at the end of `date`; wallets opened later don't exist yet. */
export function balanceAsOf(wallets: SummaryWallet[], txs: SummaryTx[], date: DateKey): number {
  const existing = wallets.filter((w) => w.initialDate <= date)
  const balances = computeBalances(
    existing,
    txs.filter((tx) => tx.date <= date),
  )
  return existing.reduce((sum, w) => sum + (balances.get(w.id) ?? 0), 0)
}

export function summarizeRange(
  wallets: SummaryWallet[],
  txs: SummaryTx[],
  range: { start: DateKey; end: DateKey },
  walletId?: string,
): RangeSummary {
  const inScope = scope(wallets, walletId)
  const opening = balanceAsOf(inScope, txs, addDays(range.start, -1))
  const closing = balanceAsOf(inScope, txs, range.end)

  let income = 0
  let expense = 0
  for (const tx of txs) {
    if (tx.date < range.start || tx.date > range.end) continue
    if (walletId && tx.walletId !== walletId) continue
    if (tx.type === 'income') income += tx.amount
    else if (tx.type === 'expense') expense += tx.amount
    else if (tx.type === 'refund') expense -= tx.amount
  }
  expense = Math.max(0, expense)
  return { opening, income, expense, other: closing - opening - income + expense, closing }
}
