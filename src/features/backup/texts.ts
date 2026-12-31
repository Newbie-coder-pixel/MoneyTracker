import { DataChangedError, SnapshotError } from '../../db/snapshots'
import { t } from '../../i18n'
import type { Money } from '../../lib/money'

/** Why a restore or "Hapus semua data" didn't go through. Whatever it was, the data is as it was. */
export function failureText(e: unknown): string {
  if (e instanceof SnapshotError || e instanceof DataChangedError) return e.message
  return t().backup.failed(e instanceof Error ? e.message : String(e))
}

/** A balance, also one that a broken row makes impossible to add up. */
export const balanceText = (amount: number, money: Money): string => (Number.isNaN(amount) ? t().backup.unknownBalance : money.rupiah(amount))
