import type { DateKey } from '../db/types'
import type { AppData } from './backup'
import { computeBalances, totalBalance } from './balance'
import { isPerson } from './people'

/** What a version of the data comes to today. */
export interface Totals {
  /** The "Saldo total" of Beranda. Not a number (NaN) when a broken row can't be added up. */
  balance: number
  transactions: number
  /** The user's own. */
  wallets: number
  people: number
  categories: number
  budgets: number
  recurring: number
}

export function totalsOf(data: AppData, today: DateKey): Totals {
  const balance = totalBalance(data.wallets, computeBalances(data.wallets, data.transactions, today))
  return {
    balance: Number.isFinite(balance) ? balance : NaN,
    transactions: data.transactions.length,
    wallets: data.wallets.filter((w) => !isPerson(w)).length,
    people: data.wallets.filter(isPerson).length,
    categories: data.categories.length,
    budgets: data.budgets.length,
    recurring: data.recurring.length,
  }
}
