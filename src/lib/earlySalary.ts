import type { DateKey, Transaction } from '../db/types'
import { addDays, maxKey } from './dates'
import { monthPeriodByKey, monthPeriodOf, OVERRIDE_MAX_DAYS, overrideRange, shiftMonthKey, type PeriodConfig } from './period'

/** The default category "Gaji". */
const SALARY_CATEGORY_ID = 'cat-salary'

/** Salary that came in shortly before the next period. */
export interface EarlySalary {
  /** The incomes of that day: an allowance may come with it. */
  ids: string[]
  date: DateKey
  /** The key of the period that could start on that date. */
  period: string
}

/**
 * "Gaji sudah masuk?" (FR-4.5): the first salary of the last days before the next period that the user
 * hasn't answered for. Without starting that period on its date, all of it would be shared out over the
 * few days that are left of this one. Only a date that the start can be moved to (`setPeriodStart`).
 */
export function earlySalary(txs: Transaction[], rule: PeriodConfig, today: DateKey, answered: string[] = []): EarlySalary | null {
  const next = monthPeriodByKey(shiftMonthKey(monthPeriodOf(today, rule).key, 1), rule)
  const from = maxKey(addDays(next.start, -OVERRIDE_MAX_DAYS), overrideRange(next.key, rule).min)
  const closed = new Set(answered)
  const open = txs.filter((tx) => tx.date >= from && tx.date <= today && tx.type === 'income' && tx.categoryId === SALARY_CATEGORY_ID && !closed.has(tx.id))
  if (!open.length) return null
  const date = open.reduce((first, tx) => (tx.date < first ? tx.date : first), today)
  return { ids: open.filter((tx) => tx.date === date).map(({ id }) => id), date, period: next.key }
}
