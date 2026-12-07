import type { Category, Transaction } from '../../db/types'
import { t } from '../../i18n'
import { formatRupiah } from '../../lib/money'
import { displayNote } from '../../lib/systemNotes'

export function transactionTitle(tx: Transaction, categories: Map<string, Category>): string {
  const types = t().types
  if (tx.note) return displayNote(tx)
  if (tx.type === 'transfer') return types.transfer
  if (tx.type === 'adjustment') return types.adjustment
  const name = tx.categoryId ? categories.get(tx.categoryId)?.name : undefined
  return tx.type === 'refund' ? types.refundOf(name) : (name ?? types.transaction)
}

/** Signed amount and colour as the user reads it: money out is red "-", money in green "+". */
export function signedAmount(tx: Transaction): { text: string; className: string } {
  switch (tx.type) {
    case 'expense':
      return { text: `-${formatRupiah(tx.amount)}`, className: 'text-expense' }
    case 'income':
    case 'refund':
      return { text: `+${formatRupiah(tx.amount)}`, className: 'text-income' }
    case 'adjustment':
      return { text: `${tx.amount >= 0 ? '+' : ''}${formatRupiah(tx.amount)}`, className: 'text-text-muted' }
    case 'transfer':
      return { text: formatRupiah(tx.amount), className: 'text-text' }
  }
}
