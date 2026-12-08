import type { Period } from '../../lib/period'

/**
 * Riwayat link for a Statistik category (FR-5.5). It opens exactly the transactions behind
 * the figure: the categories' expenses AND their refunds, so there is no type filter, and
 * Riwayat's total equals Statistik's. `drill.test.ts` checks this end to end.
 */
export function categoryDrillPath(period: Pick<Period, 'start' | 'end'>, categoryIds: string[], walletId?: string): string {
  const params = new URLSearchParams({ from: period.start, to: period.end })
  if (categoryIds.length) params.set('cat', categoryIds.join(','))
  if (walletId) params.set('wallet', walletId)
  return `/riwayat?${params}`
}
