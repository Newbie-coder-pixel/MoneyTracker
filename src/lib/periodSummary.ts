import type { DateKey, Transaction, Wallet } from '../db/types'
import { computeBalances } from './balance'
import { addDays, minKey } from './dates'
import { sumFlows } from './stats'

type SummaryTx = Pick<Transaction, 'type' | 'amount' | 'walletId' | 'toWalletId' | 'date' | 'categoryId'>
type SummaryWallet = Pick<Wallet, 'id' | 'initialBalance' | 'initialDate' | 'includeInTotal' | 'archived'>

export interface RangeSummary {
  /** Balance at the end of the day before the range starts. */
  opening: number
  income: number
  /** Net expense by the shared rule in `lib/stats.ts` (same number as Statistik). */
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
export function walletsInScope<W extends SummaryWallet>(wallets: W[], walletId?: string): W[] {
  return walletId ? wallets.filter((w) => w.id === walletId) : wallets.filter((w) => w.includeInTotal && !w.archived)
}

/**
 * Combined balance of the given wallets at the end of `date`; wallets opened later don't
 * exist yet. For a date still to come it is what is there today: "Terjadwal" transactions
 * don't count before their date.
 */
export function balanceAsOf(wallets: SummaryWallet[], txs: SummaryTx[], date: DateKey, today: DateKey): number {
  const existing = wallets.filter((w) => w.initialDate <= date)
  const balances = computeBalances(existing, txs, minKey(date, today))
  return existing.reduce((sum, w) => sum + (balances.get(w.id) ?? 0), 0)
}

export function summarizeRange(
  wallets: SummaryWallet[],
  txs: SummaryTx[],
  range: { start: DateKey; end: DateKey },
  today: DateKey,
  walletId?: string,
): RangeSummary {
  const inScope = walletsInScope(wallets, walletId)
  const opening = balanceAsOf(inScope, txs, addDays(range.start, -1), today)
  const closing = balanceAsOf(inScope, txs, range.end, today)

  const { income, expense } = sumFlows(
    txs.filter((tx) => tx.date >= range.start && tx.date <= range.end && (!walletId || tx.walletId === walletId)),
    today,
  )
  return { opening, income, expense, other: closing - opening - income + expense, closing }
}
