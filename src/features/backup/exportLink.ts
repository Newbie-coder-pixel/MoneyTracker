import type { DateKey } from '../../db/types'
import { isDateKey } from '../../lib/dates'
import { NARROWINGS, type Narrowing } from '../../lib/filter'
import { ALL_TIME, PERIOD_PARAM } from '../transactions/historyScope'

/** What goes into a CSV or PDF (FR-9.3, FR-9.8). */
export interface ExportChoice {
  /** `current` and `previous` are payday periods. */
  period: 'current' | 'previous' | 'all' | 'custom'
  /** The dates of `custom`; one that is missing is no limit. */
  from?: DateKey
  to?: DateKey
  walletId?: string
}

/** What Riwayat or Statistik shows when its export button is tapped. */
interface Shown {
  from?: DateKey
  to?: DateKey
  walletId?: string
  /** Filters that are on there, but that a file doesn't follow. */
  narrowed?: Narrowing[]
}

/** The link to the export of the same dates and wallet. */
export function exportPath({ from, to, walletId, narrowed }: Shown): string {
  const params = new URLSearchParams()
  if (from) params.set('from', from)
  if (to) params.set('to', to)
  if (!from && !to) params.set(PERIOD_PARAM, ALL_TIME)
  if (walletId) params.set('wallet', walletId)
  if (narrowed?.length) params.set('filter', narrowed.join(','))
  return `/lainnya/backup?${params}`
}

/** What that link asks for, or null when the screen was opened in another way. */
export function readExportPath(params: URLSearchParams): { choice: ExportChoice; narrowed: Narrowing[] } | null {
  if (!['from', 'to', PERIOD_PARAM].some((name) => params.has(name))) return null
  const date = (name: string) => (isDateKey(params.get(name)) ? params.get(name)! : undefined)
  const [from, to] = [date('from'), date('to')]
  const filters = params.get('filter')?.split(',')
  return {
    choice: { period: from || to ? 'custom' : 'all', from, to, walletId: params.get('wallet') || undefined },
    narrowed: NARROWINGS.filter((name) => filters?.includes(name)),
  }
}
