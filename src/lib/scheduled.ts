import type { DateKey, Transaction } from '../db/types'

/**
 * A transaction dated after today is "Terjadwal": it is listed, but counts in no balance,
 * total, chart or budget until its date arrives (FR-1.10). Every calculation takes `today`
 * and leaves these out itself, so all screens agree without filtering on their own.
 */
export function isScheduled(tx: Pick<Transaction, 'date'>, today: DateKey): boolean {
  return tx.date > today
}
