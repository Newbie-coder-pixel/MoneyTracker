import type { Category, Transaction, Wallet } from '../../db/types'
import { t } from '../../i18n'
import type { Money } from '../../lib/money'
import { isPerson } from '../../lib/people'
import { displayNote } from '../../lib/systemNotes'

/** What a transfer is: with a person in it, it says whose money it is or was (FR-11.7). */
export function transferTitle(from: Wallet | undefined, to: Wallet | undefined): string {
  const types = t().types
  if (from && isPerson(from)) return to && isPerson(to) ? types.moneyBetween(from.name, to.name) : types.moneyFrom(from.name)
  return to && isPerson(to) ? types.moneyTo(to.name) : types.transfer
}

export function transactionTitle(tx: Transaction, categories: Map<string, Category>, wallets: Map<string, Wallet>): string {
  const types = t().types
  const note = displayNote(tx)
  if (note) return note
  if (tx.type === 'transfer') return transferTitle(wallets.get(tx.walletId), wallets.get(tx.toWalletId ?? ''))
  if (tx.type === 'adjustment') return types.adjustment
  const name = tx.categoryId ? categories.get(tx.categoryId)?.name : undefined
  return tx.type === 'refund' ? types.refundOf(name) : (name ?? types.transaction)
}

/** Signed amount and colour as the user reads it: money out is red "-", money in green "+". */
export function signedAmount(tx: Transaction, money: Money): { text: string; className: string } {
  switch (tx.type) {
    case 'expense':
      return { text: money.spent(tx.amount), className: 'text-expense' }
    case 'income':
    case 'refund':
      return { text: money.received(tx.amount), className: 'text-income' }
    case 'adjustment':
      return { text: money.signed(tx.amount), className: 'text-text-muted' }
    case 'transfer':
      return { text: money.rupiah(tx.amount), className: 'text-text' }
  }
}
