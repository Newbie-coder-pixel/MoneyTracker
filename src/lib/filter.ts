import type { DateKey, Transaction, TransactionType } from '../db/types'
import { sumFlows } from './stats'
import { storedNote } from './systemNotes'

export interface TxFilter {
  q?: string
  type?: TransactionType
  /** One or more categories (`cat=a,b` in the URL; several = Statistik's folded "Lainnya" slice). */
  categoryIds?: string[]
  walletId?: string
  from?: DateKey
  to?: DateKey
  min?: number
  max?: number
}

const FILTER_PARAMS = ['q', 'type', 'cat', 'wallet', 'from', 'to', 'min', 'max'] as const
const TYPES: TransactionType[] = ['expense', 'income', 'transfer', 'refund', 'adjustment']

/** Filters live in the URL so Statistik can deep-link a drill-down into Riwayat (FR-5.5). */
export function filterFromParams(params: URLSearchParams): TxFilter {
  const num = (key: string) => {
    const v = Number(params.get(key))
    return params.get(key) && Number.isFinite(v) ? v : undefined
  }
  const type = params.get('type') as TransactionType | null
  const cats = (params.get('cat') ?? '').split(',').filter(Boolean)
  return {
    q: params.get('q') || undefined,
    type: type && TYPES.includes(type) ? type : undefined,
    categoryIds: cats.length ? cats : undefined,
    walletId: params.get('wallet') || undefined,
    from: params.get('from') || undefined,
    to: params.get('to') || undefined,
    min: num('min'),
    max: num('max'),
  }
}

export function filterToParams(filter: TxFilter, base = new URLSearchParams()): URLSearchParams {
  const params = new URLSearchParams(base)
  for (const key of FILTER_PARAMS) params.delete(key)
  const set = (key: string, value: string | number | undefined) => value !== undefined && value !== '' && params.set(key, String(value))
  set('q', filter.q)
  set('type', filter.type)
  set('cat', filter.categoryIds?.join(','))
  set('wallet', filter.walletId)
  set('from', filter.from)
  set('to', filter.to)
  set('min', filter.min)
  set('max', filter.max)
  return params
}

/** The filters that show only some of the transactions of a period and wallet, by their URL name (both amounts as one). */
export const NARROWINGS = ['q', 'type', 'cat', 'amount'] as const
export type Narrowing = (typeof NARROWINGS)[number]

/** Which of those are on. Balances and exported files can't follow them. */
export function narrowedBy(f: TxFilter): Narrowing[] {
  const on: Record<Narrowing, boolean> = { q: !!f.q, type: !!f.type, cat: !!f.categoryIds?.length, amount: f.min !== undefined || f.max !== undefined }
  return NARROWINGS.filter((name) => on[name])
}

/** Count of active filters other than search and type chips (for the filter button badge). */
export function advancedFilterCount(f: TxFilter): number {
  return [f.categoryIds?.length || undefined, f.walletId, f.from, f.to, f.min, f.max].filter((v) => v !== undefined).length
}

type NameOf = (id: string) => string | undefined

/**
 * Search matches the note, the category name (FR-4.3) or the name of a person the money came from or went
 * to (FR-11.7). Wallet matches either side of a transfer. Amount range uses the absolute amount.
 */
export function filterTransactions(txs: Transaction[], f: TxFilter, categoryName: NameOf, personName: NameOf = () => undefined): Transaction[] {
  const q = f.q?.trim().toLowerCase()
  return txs.filter((tx) => {
    if (f.type && tx.type !== f.type) return false
    if (f.categoryIds?.length && !(tx.categoryId && f.categoryIds.includes(tx.categoryId))) return false
    if (f.walletId && tx.walletId !== f.walletId && tx.toWalletId !== f.walletId) return false
    if (f.from && tx.date < f.from) return false
    if (f.to && tx.date > f.to) return false
    const abs = Math.abs(tx.amount)
    if (f.min !== undefined && abs < f.min) return false
    if (f.max !== undefined && abs > f.max) return false
    if (q) {
      const names = [tx.categoryId && categoryName(tx.categoryId), personName(tx.walletId), tx.toWalletId && personName(tx.toWalletId)]
      if (![storedNote(tx), ...names].some((text) => text?.toLowerCase().includes(q))) return false
    }
    return true
  })
}

/** Deterministic order: date, then time, then createdAt — newest first (FR-4.2). */
export function compareNewestFirst(a: Transaction, b: Transaction): number {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1
  if (a.time !== b.time) return a.time < b.time ? 1 : -1
  return b.createdAt - a.createdAt
}

/** The order of a ledger, for the files that leave the app (FR-9.3, FR-9.8). */
export const oldestFirst = (a: Transaction, b: Transaction): number => compareNewestFirst(b, a)

export interface DayGroup {
  date: DateKey
  txs: Transaction[]
  /** Net expense (shared rule, `sumFlows`) and income of the day, for the subtotal; 0 while the day is still to come. */
  expense: number
  income: number
}

/** Groups already-sorted transactions by day, keeping order (FR-4.2). */
export function groupByDay(sorted: Transaction[], today: DateKey): DayGroup[] {
  const groups: { date: DateKey; txs: Transaction[] }[] = []
  for (const tx of sorted) {
    let group = groups[groups.length - 1]
    if (!group || group.date !== tx.date) {
      group = { date: tx.date, txs: [] }
      groups.push(group)
    }
    group.txs.push(tx)
  }
  return groups.map((g) => ({ ...g, ...sumFlows(g.txs, today) }))
}

/**
 * Shows only the first `count` transactions (infinite scroll) while keeping each day's
 * subtotal for the whole day, so a day cut off at the page edge never shows a partial sum.
 */
export function limitGroups(groups: DayGroup[], count: number): DayGroup[] {
  const out: DayGroup[] = []
  let left = count
  for (const g of groups) {
    if (left <= 0) break
    out.push(left >= g.txs.length ? g : { ...g, txs: g.txs.slice(0, left) })
    left -= g.txs.length
  }
  return out
}
