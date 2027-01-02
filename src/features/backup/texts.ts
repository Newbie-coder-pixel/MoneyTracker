import { DataChangedError, SnapshotError } from '../../db/snapshots'
import { t } from '../../i18n'
import { formatDayShortYear } from '../../lib/dates'
import type { Opening } from '../../lib/merge'
import type { Money } from '../../lib/money'
import { debtDetail, debtText } from '../../lib/people'

/** Why a restore or "Hapus semua data" didn't go through. Whatever it was, the data is as it was. */
export function failureText(e: unknown): string {
  if (e instanceof SnapshotError || e instanceof DataChangedError) return e.message
  return t().backup.failed(e instanceof Error ? e.message : String(e))
}

/** A balance, also one that a broken row makes impossible to add up. */
export const balanceText = (amount: number, money: Money): string => (Number.isNaN(amount) ? t().backup.unknownBalance : money.rupiah(amount))

/** The same for a person, in words: next to the name, or as a sentence with it. */
export const owedText = (amount: number, money: Money, name?: string): string =>
  Number.isNaN(amount) ? t().backup.unknownBalance : name === undefined ? debtDetail(amount, money) : debtText(name, amount, money)

/** What was owed already when a person was added. Hidden it doesn't say whether there was anything. */
export function owedBeforeText({ initialBalance, initialDate }: Opening, money: Money): string {
  const m = t().backup
  if (money.hidden) return money.rupiah(initialBalance)
  return initialBalance ? m.openingSince(debtDetail(initialBalance, money), formatDayShortYear(initialDate)) : m.owedNothing
}
