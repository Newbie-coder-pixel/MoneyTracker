import type { Period } from '../../lib/period'

/**
 * Riwayat link for a Statistik category (FR-5.5). It opens exactly the transactions behind
 * the figure: the categories' expenses AND their refunds, so there is no type filter, and
 * Riwayat's total equals Statistik's. `drill.test.ts` checks this end to end. Null when Riwayat
 * can't: its filter has no way to ask for what has no category (old data), and would show everything,
 * and it splits at a comma, which an id in a crafted file may have.
 */
export function categoryDrillPath(period: Pick<Period, 'start' | 'end'>, categoryIds: string[], walletId?: string): string | null {
  if (categoryIds.some((id) => !id || id.includes(','))) return null
  const params = new URLSearchParams({ from: period.start, to: period.end })
  if (categoryIds.length) params.set('cat', categoryIds.join(','))
  if (walletId) params.set('wallet', walletId)
  return `/riwayat?${params}`
}
