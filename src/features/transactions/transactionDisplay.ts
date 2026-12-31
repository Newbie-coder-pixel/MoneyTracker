import type { Category, Transaction } from '../../db/types'
import { t } from '../../i18n'
import type { Money } from '../../lib/money'
import { displayNote } from '../../lib/systemNotes'

export function transactionTitle(tx: Transaction, categories: Map<string, Category>): string {
  const types = t().types
  const note = displayNote(tx)
  if (note) return note
  if (tx.type === 'transfer') return types.transfer
  if (tx.type === 'adjustment') return types.adjustment
  const name = tx.categoryId ? categories.get(tx.categoryId)?.name : undefined
  return tx.type === 'refund' ? types.refundOf(name) : (name ?? types.transaction)
}

/** Signed amount and colour as the user reads it: money out is red "-", money in green "+". */
export function signedAmount(tx: Transaction, money: Money): { text: string; className: string } {
  switch (tx.type) {
    case 'expense':
      return { text: `-${money.rupiah(tx.amount)}`, className: 'text-expense' }
    case 'income':
    case 'refund':
      return { text: `+${money.rupiah(tx.amount)}`, className: 'text-income' }
    case 'adjustment':
      return { text: money.signed(tx.amount), className: 'text-text-muted' }
    case 'transfer':
      return { text: money.rupiah(tx.amount), className: 'text-text' }
  }
}
