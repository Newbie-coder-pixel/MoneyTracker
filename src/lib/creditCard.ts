import type { DateKey, Transaction, Wallet } from '../db/types'
import { computeBalances, countsInBalance } from './balance'
import { addDays, addMonthsClamped, parseDateKey } from './dates'

type Card = Pick<Wallet, 'id' | 'statementDay' | 'dueDay' | 'initialBalance' | 'initialDate'>
type CardTx = Pick<Transaction, 'type' | 'amount' | 'walletId' | 'toWalletId' | 'categoryId' | 'date'>

export interface CardStatement {
  /** Most recent statement date on/before today. */
  statementDate: DateKey
  /** Next due date after the statement date. */
  dueDate: DateKey
  /** Still to pay: all debt on the statement date minus what was paid or refunded since; ≥ 0 (FR-3.7). */
  billAmount: number
  /** The part of `billAmount` that was already on the previous statement. Payments settle it first. */
  carriedOver: number
  /** When the previous statement, and so the carried-over part, was due. */
  carriedOverDueDate: DateKey
  /** The rest of `billAmount`: what this statement added. */
  newCharges: number
  paid: boolean
  /** The due date has passed and there is still something to pay. */
  overdue: boolean
}

/** Most recent date with day `day` (clamped to month end) that is ≤ date. */
function lastDayOnOrBefore(date: DateKey, day: number): DateKey {
  const { year, month } = parseDateKey(date)
  const thisMonth = addMonthsClamped(year, month, 0, day)
  return thisMonth <= date ? thisMonth : addMonthsClamped(year, month, -1, day)
}

/** First date with day `day` (clamped) strictly after date. */
function firstDayAfter(date: DateKey, day: number): DateKey {
  const { year, month } = parseDateKey(date)
  const thisMonth = addMonthsClamped(year, month, 0, day)
  return thisMonth > date ? thisMonth : addMonthsClamped(year, month, 1, day)
}

/** Paid into the card: transfers in, income (cashback) and upward adjustments. Refunds are counted by `refundedOf`. */
function paidInto(cardId: string, tx: CardTx): number {
  if (tx.type === 'transfer') return tx.toWalletId === cardId ? tx.amount : 0
  if (tx.walletId !== cardId) return 0
  if (tx.type === 'income') return tx.amount
  return tx.type === 'adjustment' ? Math.max(0, tx.amount) : 0
}

/**
 * How much the refunds in `later` (everything after a statement) take off that statement. The
 * app can't know which purchase a refund is for, so in doubt the bill stays the higher one: a
 * refund first cancels newer purchases on the card in its category, dated the same day or
 * before it, and only what is left over is for the statement. Going by date, with one sum per
 * category, cancels each purchase only once.
 */
function refundedOf(cardId: string, later: CardTx[]): number {
  // By date, and on the same day the purchases first.
  const sortKey = (tx: CardTx) => `${tx.date} ${tx.type === 'refund' ? 1 : 0}`
  const own = later
    .filter((tx) => tx.walletId === cardId && (tx.type === 'expense' || tx.type === 'refund'))
    .sort((a, b) => sortKey(a).localeCompare(sortKey(b)))
  /** Per category: bought since the statement and not cancelled yet. */
  const open = new Map<string | undefined, number>()
  let refunded = 0
  for (const { type, amount, categoryId } of own) {
    const bought = open.get(categoryId) ?? 0
    if (type === 'expense') {
      open.set(categoryId, bought + amount)
      continue
    }
    const cancelled = Math.min(bought, amount)
    open.set(categoryId, bought - cancelled)
    refunded += amount - cancelled
  }
  return refunded
}

/**
 * What is still unpaid today of the statement printed on `statementDate`. Payments after it
 * settle this debt before anything newer, and refunds only what `refundedOf` leaves for it, so
 * an older statement is always paid off first and never exceeds a later one.
 */
function unpaidOf(card: Card, dueDay: number, txs: CardTx[], statementDate: DateKey, today: DateKey): number {
  // A card opened after this statement was due: its opening debt is for the next statement,
  // otherwise it would be overdue the moment it is added.
  if (card.initialDate > firstDayAfter(statementDate, dueDay)) return 0
  const debt = -(computeBalances([card], txs, statementDate).get(card.id) ?? 0)
  const later = txs.filter((tx) => tx.date > statementDate && countsInBalance(card, tx.date, today))
  const paid = later.reduce((sum, tx) => sum + paidInto(card.id, tx), 0)
  return Math.max(0, debt - paid - refundedOf(card.id, later))
}

export function cardStatement(card: Card, txs: CardTx[], today: DateKey): CardStatement | null {
  const { statementDay, dueDay } = card
  if (!statementDay || !dueDay) return null
  const statementDate = lastDayOnOrBefore(today, statementDay)
  const previous = lastDayOnOrBefore(addDays(statementDate, -1), statementDay)
  const dueDate = firstDayAfter(statementDate, dueDay)

  const billAmount = unpaidOf(card, dueDay, txs, statementDate, today)
  const carriedOver = unpaidOf(card, dueDay, txs, previous, today)
  return {
    statementDate,
    dueDate,
    billAmount,
    carriedOver,
    carriedOverDueDate: firstDayAfter(previous, dueDay),
    newCharges: billAmount - carriedOver,
    paid: billAmount === 0,
    overdue: billAmount > 0 && today > dueDate,
  }
}

/** Used limit as a fraction (0–1+); debt is the negative balance. */
export function limitUsage(balance: number, limit: number | undefined): number {
  if (!limit || limit <= 0) return 0
  return Math.max(0, -balance) / limit
}
