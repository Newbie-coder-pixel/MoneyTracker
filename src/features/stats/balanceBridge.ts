import type { Transaction, Wallet } from '../../db/types'
import { computeBalances, totalBalance } from '../../lib/balance'
import type { Period } from '../../lib/period'
import { summarizeRange } from '../../lib/periodSummary'

export interface BalanceBridge {
  /** Balance carried over from the previous period. */
  opening: number
  /** The Selisih shown on Statistik (pemasukan − pengeluaran of this period). */
  net: number
  /** Sesuaikan Saldo, wallets opened mid-period, money in wallets left out of Saldo total. */
  other: number
  /** Balance at the end of the period (the current one: what's in the wallets now). */
  closing: number
  /** Saldo total on Beranda right now. */
  homeTotal: number
}

/**
 * Explains why Selisih isn't the wallet balance: opening + selisih (± other) = closing.
 * `other` is derived from the displayed `net`, so the rows always add up on screen,
 * the same way the Riwayat card does.
 */
export function balanceBridge(
  wallets: Pick<Wallet, 'id' | 'type' | 'initialBalance' | 'initialDate' | 'includeInTotal' | 'archived'>[],
  txs: Pick<Transaction, 'type' | 'amount' | 'walletId' | 'toWalletId' | 'date'>[],
  period: Period,
  net: number,
  walletId?: string,
): BalanceBridge {
  const { opening, closing } = summarizeRange(wallets, txs, { start: period.start, end: period.end }, walletId)
  return {
    opening,
    net,
    other: closing - opening - net,
    closing,
    homeTotal: totalBalance(wallets, computeBalances(wallets, txs)),
  }
}
