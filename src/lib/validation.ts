import type { DateKey, Recurring, Transaction, TransactionType, Wallet } from '../db/types'
import { t } from '../i18n'
import { isDateKey, parseDateKey } from './dates'
import { formatNumber, formatRupiah, MAX_AMOUNT } from './money'
import { isPerson } from './people'

export interface TransactionInput {
  type: TransactionType
  amount: number
  categoryId?: string
  walletId?: string
  toWalletId?: string
  note?: string
  /** A schedule's template has none. */
  date?: DateKey
}

export const NOTE_MAX = 140

/** The days a form accepts. A year outside them is a typo: half typed (0202) or with a digit too many. */
export const MIN_DATE: DateKey = '2000-01-01'
export const MAX_DATE: DateKey = '2100-12-31'

/** Input the user can correct; its message is shown on the form. */
export class ValidationError extends Error {}
/** The one that the form shows at the note field, where the suggestions are. */
export class NoteMissingError extends ValidationError {}

/** What is wrong when one of these amounts from a form is not one (NaN, see `parseAmount`), or null. One that isn't there is fine. */
export const amountProblem = (...amounts: (number | undefined)[]): string | null => (amounts.some(Number.isNaN) ? t().validation.amountWhole(formatNumber(25_000)) : null)

/** What is wrong with a debt from a form that is below 0, or null: a pasted minus could mean either way (FR-1.8). */
export const debtProblem = (debt: number): string | null => (debt < 0 ? t().validation.debtMinus(formatNumber(25_000)) : null)

/** What is wrong with these dates from a form, or null (FR-1.8). One that isn't there is fine. */
export function dateProblem(...dates: (DateKey | undefined)[]): string | null {
  if (dates.every((date) => date === undefined || (isDateKey(date) && date >= MIN_DATE && date <= MAX_DATE))) return null
  return t().validation.dateYear(parseDateKey(MIN_DATE).year, parseDateKey(MAX_DATE).year)
}

/** The most that "Setiap … bulan" and "… kali" of a schedule can be. */
export const MAX_INTERVAL = 99
export const MAX_TIMES = 999

/** What is typed as a count, or NaN for anything but a whole number. It is never rounded or cut off: "1,5" is not 1, and not 15 either. */
export const parseWhole = (text: string): number => (/^\d+$/.test(text.trim()) ? Number(text) : NaN)

const isCount = (n: number, max: number) => Number.isInteger(n) && n >= 1 && n <= max

/** What is wrong with when a schedule runs, in the order of its form, or null (FR-7.2). An end date that is still empty is '', not undefined. */
export function scheduleProblem({ startDate, endDate, interval, maxCount }: Pick<Recurring, 'startDate' | 'endDate' | 'interval' | 'maxCount'>): string | null {
  const m = t().validation
  return (
    (isCount(interval, MAX_INTERVAL) ? null : m.wholeInterval(MAX_INTERVAL)) ??
    dateProblem(startDate) ??
    (endDate === '' ? m.endDateMissing : dateProblem(endDate)) ??
    (endDate && endDate < startDate ? m.endBeforeStart : null) ??
    (maxCount === undefined || isCount(maxCount, MAX_TIMES) ? null : m.wholeTimes(MAX_TIMES))
  )
}

/** Returns an error message in the current language, or null when valid (FR-1.2, FR-1.8). */
export function validateTransaction(input: TransactionInput): string | null {
  const m = t().validation
  const notAnAmount = amountProblem(input.amount)
  if (notAnAmount) return notAnAmount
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
  return dateProblem(input.date)
}

/** What the user records as one of these says what it was for (FR-1.11). A transfer only may, and an adjustment gets its note from the app. */
export const needsNote = (type: TransactionType): boolean => type === 'expense' || type === 'income' || type === 'refund'

/**
 * What is wrong when it says nothing, or null; spaces are nothing. Not in `validateTransaction`,
 * because that is for schedules too, and one of those without a note gives its name.
 */
export const noteProblem = ({ type, note }: Pick<Transaction, 'type' | 'note'>): string | null => (needsNote(type) && !note.trim() ? t().validation.noteRequired : null)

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
    if (wallet.archived) return t().errors[isPerson(wallet) ? 'personArchived' : 'walletArchived'](wallet.name)
  }
  return null
}
