import type { Transaction } from '../db/types'

/** Something was entered by hand today, whatever date it has: then no daily reminder is needed (FR-8.1a). */
export function isLoggedToday(txs: Pick<Transaction, 'createdAt' | 'recurringId'>[], now: Date): boolean {
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  return txs.some((tx) => tx.createdAt >= startOfDay && !tx.recurringId)
}
