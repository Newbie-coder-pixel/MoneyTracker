import { formatDayShort } from '../../lib/dates'
import { monthPeriodByKey, monthPeriodName, shiftMonthKey, type PeriodRule } from '../../lib/period'
import type { HistoryScope } from './historyScope'

export interface SummaryText {
  openingLabel: string
  openingHint?: string
  closingLabel: string
  closingHint?: string
}

export interface SummaryTextInput {
  scope: HistoryScope
  rule: PeriodRule
  opening: number
  closing: number
  /** Riwayat is filtered to one wallet. */
  walletFiltered: boolean
  /** Saldo total on Beranda right now. */
  homeTotal: number
}

/**
 * Wording for the Riwayat balance card. The period's opening balance is called
 * "Sisa <previous month>" rather than "Saldo awal", which already means a wallet's
 * starting balance on the wallet form; using one name for two numbers was confusing.
 * A negative leftover is normal (spent more than came in before payday): it is
 * carried over and this period's income covers it, so it is explained, not flagged.
 */
export function summaryText({ scope, rule, opening, closing, walletFiltered, homeTotal }: SummaryTextInput): SummaryText {
  if (scope.kind !== 'period') {
    const start = scope.kind === 'custom' ? scope.from : undefined
    return {
      openingLabel: start ? `Saldo sebelum ${formatDayShort(start)}` : 'Saldo awal',
      closingLabel: 'Saldo akhir',
    }
  }

  const { period, isCurrent } = scope
  const previous = monthPeriodName(monthPeriodByKey(shiftMonthKey(period.key, -1), rule))
  const next = monthPeriodName(monthPeriodByKey(shiftMonthKey(period.key, 1), rule))
  return {
    openingLabel: `Sisa ${previous}`,
    openingHint: opening < 0 ? 'Kekurangan periode lalu, ditutup pemasukan periode ini' : 'Saldo di akhir periode sebelumnya',
    closingLabel: 'Saldo akhir',
    closingHint: isCurrent
      ? !walletFiltered && closing === homeTotal
        ? 'Sama dengan Saldo total di Beranda'
        : undefined
      : `Jadi sisa awal ${next}`,
  }
}
