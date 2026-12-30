import type { TransactionType, Wallet } from '../db/types'
import { t } from '../i18n'
import { formatRupiah, MAX_AMOUNT } from './money'

export interface TransactionInput {
  type: TransactionType
  amount: number
  categoryId?: string
  walletId?: string
  toWalletId?: string
  note?: string
}

export const NOTE_MAX = 140

/** Input the user can correct; its message is shown on the form. */
export class ValidationError extends Error {}

/** Returns an error message in the current language, or null when valid (FR-1.2, FR-1.8). */
export function validateTransaction(input: TransactionInput): string | null {
  const m = t().validation
  if (input.type !== 'adjustment') {
    if (!Number.isInteger(input.amount) || input.amount <= 0) return m.amountPositive
    if (input.amount > MAX_AMOUNT) return m.amountMax(formatRupiah(MAX_AMOUNT))
  }
  if (!input.walletId) return m.chooseWallet
  if ((input.type === 'expense' || input.type === 'income' || input.type === 'refund') && !input.categoryId) return m.chooseCategory
  if (input.type === 'transfer') {
    if (!input.toWalletId) return m.chooseToWallet
    if (input.toWalletId === input.walletId) return m.sameWallet
  }
  if ((input.note ?? '').length > NOTE_MAX) return m.noteMax(NOTE_MAX)
  return null
}

/** The wallets something is recorded in. */
export interface WalletUse {
  type: TransactionType
  walletId: string
  toWalletId?: string
}

/**
 * Why nothing new can be recorded in these wallets, or null: the source or a transfer's
 * destination is archived (FR-3.8) or gone, or both are the same.
 */
export function walletProblem({ type, walletId, toWalletId }: WalletUse, wallets: Wallet[]): string | null {
  if (type === 'transfer' && walletId === toWalletId) return t().validation.sameWallet
  for (const id of type === 'transfer' ? [walletId, toWalletId] : [walletId]) {
    const wallet = wallets.find((w) => w.id === id)
    if (!wallet) return t().errors.walletNotFound
    if (wallet.archived) return t().errors.walletArchived(wallet.name)
  }
  return null
}
