import type { Wallet } from '../db/types'
import { getLocale, t } from '../i18n'
import type { Money } from './money'

/**
 * Someone who borrows from the user or lends to them (FR-11.1). It is a wallet, so the normal rules for
 * transfers and balances do the work, but what is on it is no money of the user's. Whatever counts
 * wallets, offers them or warns about them asks this first.
 */
export const isPerson = (wallet: Pick<Wallet, 'type'> | undefined): boolean => wallet?.type === 'person'

/** Whether what is in it is part of "Saldo total" (PRD §6.2): never for a person, whatever a crafted file says. */
export const isInTotal = (wallet: Pick<Wallet, 'type' | 'includeInTotal' | 'archived'>): boolean => wallet.includeInTotal && !wallet.archived && !isPerson(wallet)

/** What the user owes this person and has to pay out of the money in the wallets (FR-11.6). With "Bayar nanti" that is nothing yet. */
export const owedTo = (person: Pick<Wallet, 'type' | 'payLater' | 'archived'>, balance: number): number =>
  isPerson(person) && !person.payLater && !person.archived ? Math.max(0, -balance) : 0

/** What all people together owe the user, and what the user owes all of them. */
export function debtTotals(wallets: Pick<Wallet, 'id' | 'type' | 'archived'>[], balances: Map<string, number>): { owedToMe: number; iOwe: number } {
  const all = wallets.filter((w) => isPerson(w) && !w.archived).map((w) => balances.get(w.id) ?? 0)
  const sum = (amounts: number[]) => amounts.reduce((total, amount) => total + Math.max(0, amount), 0)
  return { owedToMe: sum(all), iOwe: sum(all.map((balance) => -balance)) }
}

/**
 * The order of a list of people (FR-11.2): who owes the user, whom the user owes, and who is settled, each
 * by name. With the eye closed it is by name alone, because the place in the list would say who owes whom (FR-4.4).
 */
export function inOrder<P extends Pick<Wallet, 'id' | 'name'>>(people: P[], balances: Map<string, number>, hidden: boolean): P[] {
  const group = ({ id }: P) => {
    const balance = hidden ? 0 : (balances.get(id) ?? 0)
    return balance > 0 ? 0 : balance < 0 ? 1 : 2
  }
  return [...people].sort((a, b) => group(a) - group(b) || a.name.localeCompare(b.name, getLocale()))
}

/**
 * "{name} berutang ke kamu {amount}": who owes whom, for `rich` to fill in. Hidden it is only the two of them,
 * because who owes whom is part of the amount.
 */
export function debtTemplate(balance: number, hidden: boolean): string {
  const m = t().people
  if (hidden) return '{name} {amount}'
  return balance > 0 ? m.owesMe('{name}', '{amount}') : balance < 0 ? m.iOwe('{name}', '{amount}') : m.isSettled('{name}')
}

/** "Riski berutang ke kamu Rp 300.000", as plain text. */
export const debtText = (name: string, balance: number, money: Money): string =>
  debtTemplate(balance, money.hidden)
    .replace('{amount}', () => money.rupiah(Math.abs(balance)))
    .replace('{name}', () => name)

/** The same for next to the name, where there is so little room that the amount has to be kept in one piece. */
export function debtDetail(balance: number, money: Money): string {
  const m = t().people
  const amount = money.rupiah(Math.abs(balance)).replace(' ', '\u00a0')
  if (money.hidden) return amount
  return balance > 0 ? m.owesMeShort(amount) : balance < 0 ? m.iOweShort(amount) : m.settled
}

/**
 * Whether money to or from a person goes past what is still owed (FR-11.5): from `before` to `after` it
 * turns around who owes whom, or makes a debt where there was none.
 */
export const goesPastDebt = (before: number, after: number): boolean => (before <= 0 && after > 0) || (before >= 0 && after < 0)

/** How that ends: "Setelah ini Riski berutang ke kamu Rp 50.000." */
const thenText = (name: string, after: number, money: Money, planned: boolean) => t().people[after > 0 ? 'thenOwesMe' : 'thenIOwe'](name, money.rupiah(Math.abs(after)), planned)

/**
 * What to say then: "Lebih Rp 50.000. Setelah ini Riski berutang ke kamu Rp 50.000." Where nothing was owed
 * it is only the second part. Hidden it says neither how much it is, nor who owes whom then.
 */
export function pastDebtText(name: string, before: number, after: number, money: Money, planned = false): string {
  const m = t().people
  if (money.hidden) return m.pastDebtHidden(name, planned)
  const then = thenText(name, after, money, planned)
  return before ? `${m.over(money.rupiah(Math.abs(after)), planned)} ${then}` : then
}

/** What to say when someone who is archived isn't settled any more (FR-3.8): before it is saved, or `done` already. */
export function archivedText(name: string, balance: number, money: Money, done = false): string {
  const m = t().people
  if (money.hidden) return m.archivedNotSettled(name)
  return `${m.archived(name)} ${done ? `${debtText(name, balance, money)}.` : thenText(name, balance, money, false)}`
}
