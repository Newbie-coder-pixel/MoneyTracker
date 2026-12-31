import type { DateKey, Transaction, Wallet } from '../../db/types'
import { t } from '../../i18n'
import { transactionsToCsv } from '../../lib/csv'
import { fileStamp, formatDayShortYear } from '../../lib/dates'
import { monthPeriodByKey, monthPeriodLabel, monthPeriodOf, shiftMonthKey, type PeriodRule } from '../../lib/period'
import { allTime, selectTransactions, type Selection } from '../../lib/report'
import type { ExportChoice } from './exportLink'
import type { ReportInput } from './reportPdf'

export type ExportKind = 'csv' | 'pdf'

/** The dates behind a choice, and the period in words. */
export function resolveChoice(choice: ExportChoice, wallets: Wallet[], transactions: Transaction[], rule: PeriodRule, today: DateKey): { selection: Selection; period: string } {
  const { walletId } = choice
  if (choice.period === 'current' || choice.period === 'previous') {
    const current = monthPeriodOf(today, rule)
    const period = choice.period === 'current' ? current : monthPeriodByKey(shiftMonthKey(current.key, -1), rule)
    return { selection: { start: period.start, end: period.end, walletId }, period: monthPeriodLabel(period) }
  }
  const all = allTime(wallets, transactions, today, walletId)
  const { start, end } = choice.period === 'all' ? all : { start: choice.from ?? all.start, end: choice.to ?? all.end }
  const dates = `${formatDayShortYear(start)} – ${formatDayShortYear(end)}`
  return { selection: { start, end, walletId }, period: choice.period === 'all' ? `${t().history.allTime} (${dates})` : dates }
}

/**
 * Makes the file, ready to be shared or downloaded. It is no backup: it changes nothing about when
 * the last one was made, and there is no password on it. jsPDF only comes in with the first PDF.
 */
export async function makeExport(kind: ExportKind, input: Omit<ReportInput, 'madeAt'>, madeAt = new Date()): Promise<File> {
  const name = `money-tracker-${t().backup.exportName[kind]}-${fileStamp(madeAt)}.${kind}`
  if (kind === 'pdf') {
    const { reportPdf } = await import('./reportPdf')
    return new File([reportPdf({ ...input, madeAt })], name, { type: 'application/pdf' })
  }
  const nameIn = (rows: { id: string; name: string }[]) => {
    const names = new Map(rows.map((row) => [row.id, row.name]))
    return (id: string) => names.get(id)
  }
  // No charset with the type: Chrome only shares the types on its list, to the letter.
  return new File([transactionsToCsv(selectTransactions(input.transactions, input.selection), nameIn(input.categories), nameIn(input.wallets))], name, { type: 'text/csv' })
}
