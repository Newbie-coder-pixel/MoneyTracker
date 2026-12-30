import type { Budget } from '../db/types'

export type BudgetLevel = 'safe' | 'warning' | 'over'

/** Safe < 80%, warning 80–99%, over ≥ 100% (FR-6.3). */
export function budgetLevel(spent: number, amount: number): BudgetLevel {
  if (amount <= 0) return spent > 0 ? 'over' : 'safe'
  const ratio = spent / amount
  if (ratio >= 1) return 'over'
  if (ratio >= 0.8) return 'warning'
  return 'safe'
}

/**
 * Rounded down, so "100%" only shows once the budget is really used up (matching
 * `budgetLevel`): Rp 5.562.953 of Rp 5.570.000 is 99%, not 100%.
 */
export function budgetPercent(spent: number, amount: number): number {
  if (amount <= 0) return spent > 0 ? 100 : 0
  return Math.floor((spent / amount) * 100)
}

/** max(0, budget − spent) ÷ days left including today (FR-6.5, PRD §6.2). */
export function perDayAllowance(amount: number, spent: number, daysLeft: number): number {
  if (daysLeft <= 0) return 0
  return Math.floor(Math.max(0, amount - spent) / daysLeft)
}

export interface ThresholdResult {
  alerted80: boolean
  alerted100: boolean
  /** Threshold to announce now, if any. At most one per evaluation. */
  fire: 80 | 100 | null
}

/**
 * Each threshold fires once per category per period; the flag resets when usage
 * falls back below it (FR-6.6). A single jump past 100% announces only 100%.
 */
export function evaluateThresholds(budget: Pick<Budget, 'amount' | 'alerted80' | 'alerted100'>, spent: number): ThresholdResult {
  const ratio = budget.amount > 0 ? spent / budget.amount : 0
  const over80 = budget.amount > 0 && ratio >= 0.8
  const over100 = budget.amount > 0 && ratio >= 1
  let fire: ThresholdResult['fire'] = null
  if (over100 && !budget.alerted100) fire = 100
  else if (over80 && !budget.alerted80) fire = 80
  return { alerted80: over80, alerted100: over100, fire }
}

/**
 * What a period that has no budgets yet starts with: the autoRepeat budgets of the latest
 * earlier period that has any (PRD §6.2). Nothing for a future period.
 */
export function budgetsForNewPeriod(budgets: Budget[], period: string, currentPeriod: string, newId: () => string): Budget[] {
  if (period > currentPeriod || budgets.some((b) => b.period === period)) return []
  const latest = budgets.reduce((key, b) => (b.period < period && b.period > key ? b.period : key), '')
  return budgets.filter((b) => b.period === latest && b.autoRepeat).map((b) => ({ ...b, id: newId(), period, alerted80: false, alerted100: false }))
}
