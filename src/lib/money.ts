import { getLocale, t } from '../i18n'

/** Largest amount accepted in any form (FR-1.8). */
export const MAX_AMOUNT = 999_999_999_999

// Digit grouping follows the chosen language: "25.000" in Indonesian, "25,000" in
// English. What is typed or pasted may be in either (parseAmount).
const numberFormats = new Map<string, Intl.NumberFormat>()
function numberFormat(maximumFractionDigits: number): Intl.NumberFormat {
  const key = `${getLocale()}|${maximumFractionDigits}`
  let format = numberFormats.get(key)
  if (!format) {
    format = new Intl.NumberFormat(getLocale(), { maximumFractionDigits })
    numberFormats.set(key, format)
  }
  return format
}

/** 25000 → "Rp 25.000", -20000 → "-Rp 20.000". */
export function formatRupiah(amount: number): string {
  const sign = amount < 0 ? '-' : ''
  return `${sign}Rp ${numberFormat(0).format(Math.abs(Math.round(amount)))}`
}

/** Expense-style signed display: "+Rp 6.500.000" / "-Rp 25.000". */
export function formatSignedRupiah(amount: number): string {
  if (amount > 0) return `+${formatRupiah(amount)}`
  return formatRupiah(amount)
}

/** Number part only: 25000 → "25.000". */
export function formatNumber(amount: number): string {
  return numberFormat(0).format(Math.round(amount))
}

/** Compact for chips and chart labels: 350000 → "350rb", 1500000 → "1,5jt" ("350K", "1.5M" in English). */
export function formatCompact(amount: number): string {
  const abs = Math.abs(amount)
  const sign = amount < 0 ? '-' : ''
  const fmt = (n: number) => numberFormat(1).format(n)
  const { thousand, million, billion } = t().money
  if (abs >= 1_000_000_000) return `${sign}${fmt(abs / 1_000_000_000)}${billion}`
  if (abs >= 1_000_000) return `${sign}${fmt(abs / 1_000_000)}${million}`
  if (abs >= 1_000) return `${sign}${fmt(abs / 1_000)}${thousand}`
  return `${sign}${abs}`
}

export type KeypadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '000' | 'back'

/** Applies one keypad press to an integer amount, never exceeding MAX_AMOUNT (FR-1.3). */
export function applyKeypad(amount: number, key: KeypadKey): number {
  if (key === 'back') return Math.floor(amount / 10)
  const next = Number(`${amount}${key}`)
  return next > MAX_AMOUNT ? amount : next
}

/** Quick-add buttons (+10rb, +50rb …), capped at MAX_AMOUNT. */
export function addCapped(amount: number, delta: number): number {
  return Math.min(MAX_AMOUNT, amount + delta)
}

/**
 * Digits grouped by three, or not at all, with "Rp" or "IDR" around them; decimals only when they
 * are zeros, or the "-" of "Rp 25.000,-". No group starts with a 0: "0,500" is a half, not 500.
 */
const AMOUNT = /^(?:(?:rp|idr)\.?\s*)?(\d+|[1-9]\d{0,2}([.,\s])\d{3}(?:\2\d{3})*)(?:[.,](?:00?|-))?(?:\s*(?:rp|idr))?$/i
const WHOLE = /^(?:\d*|[1-9]\d{0,2}([.,\s])\d{3}(?:\1\d{3})*)$/
/** A minus or plus is dropped: an expense copied from a bank has one, and where the sign matters there is a button for it. */
const SIGN = /^\s*[-\u2212+]/

const fromDigits = (text: string) => Math.min(MAX_AMOUNT, Number(text.replace(/\D/g, '')))

/**
 * The amount in a text, 0 when it is empty, or NaN when it isn't a whole amount in Rupiah (FR-1.8).
 * It reads the notation of both languages, and the "Rp 25.000,00" of a bank. It never guesses:
 * keeping only the digits once made 2.500.050 of "25.000,50".
 */
export function parseAmount(text: string): number {
  // Copied text may bring invisible characters along.
  const clean = text.replace(/\p{Cf}/gu, '').replace(SIGN, '').trim()
  if (!clean) return 0
  const amount = AMOUNT.exec(clean)
  return amount ? fromDigits(amount[1]) : NaN
}

/** What an amount field shows: the text as it was typed, for as long as the amount is still that one, or the amount in the app's own format. */
export function amountText(amount: number, typed: string | null): string {
  if (typed !== null && Object.is(parseAmount(typed), Math.abs(amount))) return typed
  return amount ? formatNumber(Math.abs(amount)) : ''
}

export interface AmountEdit {
  /** NaN while the text is not an amount. */
  amount: number
  /** What was typed, to be shown as it is until it is finished. Null: show the amount. */
  typed: string | null
  /** It was not typed digit by digit, so nothing more is coming that could still make it an amount. */
  finished: boolean
}

/** What an amount field becomes of an edit, given what it showed before and after, and the kind and content of the input event. */
export function editAmount(before: string, after: string, inputType = '', data?: string | null): AmountEdit {
  const deleted = inputType.startsWith('delete')
  // Digits that come and go in a whole number: the grouping follows.
  if ((deleted || /^\d+$/.test(data ?? '')) && WHOLE.test(before)) return { amount: fromDigits(after), typed: null, finished: false }
  const text = after.replace(SIGN, '')
  const amount = parseAmount(text)
  const finished = !deleted && !(inputType === 'insertText' && data?.length === 1)
  return { amount, typed: finished && !Number.isNaN(amount) ? null : text, finished }
}
