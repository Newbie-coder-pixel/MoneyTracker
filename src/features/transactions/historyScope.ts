import type { DateKey } from '../../db/types'
import type { TxFilter } from '../../lib/filter'
import { monthPeriodByKey, monthPeriodOf, type Period, type PeriodRule } from '../../lib/period'

/** URL param for the Riwayat period: absent = current period, `semua` = all time, `YYYY-MM` = that period. */
export const PERIOD_PARAM = 'periode'
export const ALL_TIME = 'semua'

export type HistoryScope =
  | { kind: 'period'; period: Period; isCurrent: boolean; currentKey: string }
  | { kind: 'all' }
  /** A date range from the filter sheet or a Statistik drill-down (FR-5.5); it wins over the period. */
  | { kind: 'custom'; from?: DateKey; to?: DateKey }

export function resolveScope(periodParam: string | null, filter: TxFilter, rule: PeriodRule, today: DateKey): HistoryScope {
  if (filter.from || filter.to) return { kind: 'custom', from: filter.from, to: filter.to }
  if (periodParam === ALL_TIME) return { kind: 'all' }
  const current = monthPeriodOf(today, rule)
  // Future periods have nothing to show; fall back to the current one.
  const period = periodParam && /^\d{4}-\d{2}$/.test(periodParam) && periodParam <= current.key ? monthPeriodByKey(periodParam, rule) : current
  return { kind: 'period', period, isCurrent: period.key === current.key, currentKey: current.key }
}

/** The date bounds the list is filtered to. */
export function scopeRange(scope: HistoryScope): { from?: DateKey; to?: DateKey } {
  if (scope.kind === 'period') return { from: scope.period.start, to: scope.period.end }
  if (scope.kind === 'custom') return { from: scope.from, to: scope.to }
  return {}
}

/**
 * Opening/closing balances only mean something for a closed date range and when
 * the list isn't narrowed to some of the money (search, type, category, amount).
 * A wallet filter is fine: the balances are then that wallet's.
 */
export function balanceRange(scope: HistoryScope, filter: TxFilter): { start: DateKey; end: DateKey } | null {
  if (filter.q || filter.type || filter.categoryIds?.length || filter.min !== undefined || filter.max !== undefined) return null
  const { from, to } = scopeRange(scope)
  return from && to && from <= to ? { start: from, end: to } : null
}
