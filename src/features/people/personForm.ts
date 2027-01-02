import type { DateKey, Transaction, Wallet } from '../../db/types'
import { t } from '../../i18n'
import { computeBalances } from '../../lib/balance'
import { amountProblem, debtProblem, MIN_DATE } from '../../lib/validation'

/** Who owed whom before anything was recorded here (FR-11.2). */
export type Before = 'none' | 'owesMe' | 'iOwe'

/** The opening balance of a person, as the question and the amount of the form. */
export const beforeOf = (opening: number): Before => (opening > 0 ? 'owesMe' : opening < 0 ? 'iOwe' : 'none')

/** And back: below 0 when it is the user who owes it. */
export const openingOf = (before: Before, amount: number): number => (before === 'none' ? 0 : before === 'owesMe' ? amount : 0 - amount)

/** What is wrong with the amount that goes with the answer, or null. Whoever says that something is owed also says how much. */
export function beforeProblem(before: Before, amount: number): string | null {
  if (before === 'none') return null
  return amountProblem(amount) ?? debtProblem(amount) ?? (amount === 0 ? t().people.beforeAmountMissing : null)
}

/**
 * What would still be owed with someone who is archived, when this answer is saved. Nobody looks there any more, so
 * the form says it (FR-3.8). 0 for anyone else, and for an amount that can't be read.
 */
export function leftInArchive(person: Wallet | undefined, theirs: Transaction[], opening: number, since: DateKey, today: DateKey): number {
  if (!person?.archived || Number.isNaN(opening)) return 0
  return computeBalances([{ ...person, initialBalance: opening, initialDate: opening ? since : MIN_DATE }], theirs, today).get(person.id) ?? 0
}

/** Somebody else with the same name, whatever its capitals. The archive counts as well: Riwayat lists them all. */
export function namesake<P extends Pick<Wallet, 'id' | 'name'>>(people: P[], name: string, ownId?: string): P | undefined {
  const plain = (text: string) => text.trim().toLowerCase()
  return people.find((p) => p.id !== ownId && plain(p.name) === plain(name))
}

/**
 * The date a debt from before starts on, until another one is chosen: today, or the day of the first
 * transaction with them, so that what was recorded goes on counting.
 */
export const openingDate = (theirs: Pick<Transaction, 'date'>[], today: DateKey): DateKey => theirs.reduce((first, { date }) => (date < first ? date : first), today)
