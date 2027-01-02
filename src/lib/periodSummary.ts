import type { DateKey, Transaction, Wallet } from '../db/types'
import { changeFor, computeBalances } from './balance'
import { addDays, minKey } from './dates'
import { isInTotal, isPerson } from './people'
import { isScheduled } from './scheduled'
import { sumFlows } from './stats'

type SummaryTx = Pick<Transaction, 'type' | 'amount' | 'walletId' | 'toWalletId' | 'date' | 'categoryId'>
type SummaryWallet = Pick<Wallet, 'id' | 'type' | 'initialBalance' | 'initialDate' | 'includeInTotal' | 'archived'>

export interface RangeSummary {
  /** Balance at the end of the day before the range starts. */
  opening: number
  income: number
  /** Net expense by the shared rule in `lib/stats.ts` (same number as Statistik). */
  expense: number
  /**
   * What people did to the balance (FR-11.7): lent, paid back, or paid by them without leaving a wallet
   * of the user, such as a lunch that is in `expense`.
   */
  people: number
  /**
   * Everything else that moved the balance: Sesuaikan Saldo, wallets opened during
   * the range, transfers to/from wallets outside the scope. Makes the card add up:
   * opening + income − expense + people + other = closing.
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
  return walletId ? wallets.filter((w) => w.id === walletId) : wallets.filter(isInTotal)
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

  const inRange = txs.filter((tx) => tx.date >= range.start && tx.date <= range.end)
  const isCounted = (tx: SummaryTx) => !walletId || tx.walletId === walletId
  const { income, expense } = sumFlows(inRange.filter(isCounted), today)

  const ids = new Set(wallets.filter(isPerson).map((w) => w.id))
  const withPeople = inRange.filter((tx) => !isScheduled(tx, today) && (ids.has(tx.walletId) || ids.has(tx.toWalletId ?? '')))
  const moved = balanceAsOf(inScope.map((w) => ({ ...w, initialBalance: 0 })), withPeople, range.end, today)
  // What of it is in `income` and `expense`, also when it moved no money in scope: a person paid, or was let off.
  const isFlow = ({ type }: SummaryTx) => type !== 'transfer' && type !== 'adjustment'
  const said = withPeople.filter((tx) => isCounted(tx) && isFlow(tx)).reduce((sum, tx) => sum + changeFor(tx.walletId, tx), 0)
  const people = moved - said
  return { opening, income, expense, people, other: closing - opening - income + expense - people, closing }
}
