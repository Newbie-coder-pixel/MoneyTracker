import type { DateKey, Transaction } from '../db/types'
import { diffDays } from './dates'
import type { Period } from './period'
import { isScheduled } from './scheduled'

type StatTx = Pick<Transaction, 'type' | 'amount' | 'categoryId' | 'walletId' | 'date'>
type FlowTx = Pick<Transaction, 'type' | 'amount' | 'categoryId' | 'date'>

export interface StatFilter {
  /** Only transactions on this wallet (FR-5.4); undefined = all wallets. */
  walletId?: string
}

/** Only its dates matter here. */
type Range = Pick<Period, 'start' | 'end'>

const inRange = (tx: StatTx, period: Range) => tx.date >= period.start && tx.date <= period.end
const matches = (tx: StatTx, filter: StatFilter) => !filter.walletId || tx.walletId === filter.walletId

/*
 * THE definition of "pengeluaran" (FR-1.9, PRD §6.2), shared by Beranda, Riwayat,
 * Statistik and Budget so the same transactions always give the same number:
 * per category, expenses minus refunds, never below 0; then summed. Transfers and
 * adjustments don't count. Clamping per category (not on the grand total) means a
 * refund larger than its category's spending can't eat into other categories.
 * Rows without a category (not creatable, but possible in old data) share one bucket.
 * Transactions dated after `today` ("Terjadwal") don't count yet, so every function
 * here takes `today` and has no default for it: a screen can't forget it.
 */
const bucket = (tx: FlowTx) => tx.categoryId ?? ''

function addNet(net: Map<string, number>, tx: FlowTx) {
  if (tx.type === 'expense') net.set(bucket(tx), (net.get(bucket(tx)) ?? 0) + tx.amount)
  else if (tx.type === 'refund') net.set(bucket(tx), (net.get(bucket(tx)) ?? 0) - tx.amount)
}

function clampedTotal(net: Map<string, number>): number {
  let sum = 0
  for (const amount of net.values()) sum += Math.max(0, amount)
  return sum
}

/** Income and net expense of an already-selected set of transactions (see above). */
export function sumFlows(txs: Iterable<FlowTx>, today: DateKey): { income: number; expense: number } {
  const net = new Map<string, number>()
  let income = 0
  for (const tx of txs) {
    if (isScheduled(tx, today)) continue
    if (tx.type === 'income') income += tx.amount
    else addNet(net, tx)
  }
  return { income, expense: clampedTotal(net) }
}

const select = (txs: StatTx[], period: Range, today: DateKey, filter: StatFilter) =>
  txs.filter((tx) => inRange(tx, period) && !isScheduled(tx, today) && matches(tx, filter))

/** Net expense per category (the rows add up to `flowTotals().expense`). Sorted largest first. */
export function expenseByCategory(txs: StatTx[], period: Range, today: DateKey, filter: StatFilter = {}): { categoryId: string; amount: number }[] {
  const net = new Map<string, number>()
  for (const tx of select(txs, period, today, filter)) addNet(net, tx)
  return [...net]
    .map(([categoryId, amount]) => ({ categoryId, amount: Math.max(0, amount) }))
    .filter((row) => row.amount > 0)
    .sort((a, b) => b.amount - a.amount)
}

/** A category's share of all spending, in whole percents. */
export const percentOf = (amount: number, total: number): number => Math.round((amount / total) * 100)

/** That percentage as text. An amount that is there never has "0%" next to it. */
export const percentText = (percent: number, amount: number): string => (percent === 0 && amount > 0 ? '<1%' : `${percent}%`)

export function incomeByCategory(txs: StatTx[], period: Period, today: DateKey, filter: StatFilter = {}): { categoryId: string; amount: number }[] {
  const totals = new Map<string, number>()
  for (const tx of select(txs, period, today, filter)) {
    if (tx.type === 'income') totals.set(bucket(tx), (totals.get(bucket(tx)) ?? 0) + tx.amount)
  }
  return [...totals].map(([categoryId, amount]) => ({ categoryId, amount })).sort((a, b) => b.amount - a.amount)
}

export function flowTotals(txs: StatTx[], period: Period, today: DateKey, filter: StatFilter = {}): { income: number; expense: number } {
  return sumFlows(select(txs, period, today, filter), today)
}

/** Net expense of each category in a period, to look up what a budget measures. A category without any isn't in it. */
export function spentByCategory(txs: StatTx[], period: Period, today: DateKey): Map<string, number> {
  return new Map(expenseByCategory(txs, period, today).map((row) => [row.categoryId, row.amount]))
}

function byDay(txs: StatTx[], days: DateKey[], today: DateKey, filter: StatFilter): Map<DateKey, StatTx[]> {
  const map = new Map<DateKey, StatTx[]>(days.map((d) => [d, []]))
  for (const tx of txs) if (!isScheduled(tx, today) && matches(tx, filter)) map.get(tx.date)?.push(tx)
  return map
}

/** Per-day net expense and income — each day equals Riwayat's subtotal for that day. */
export function dailyFlows(
  txs: StatTx[],
  days: DateKey[],
  today: DateKey,
  filter: StatFilter = {},
): { date: DateKey; expense: number; income: number }[] {
  const map = byDay(txs, days, today, filter)
  return days.map((date) => ({ date, ...sumFlows(map.get(date) ?? [], today) }))
}

/**
 * Running net expense from the first day through each day. Computed on the running
 * per-category totals, so the last point always equals the period total (summing
 * per-day values would not when a refund lands on a different day than its purchase).
 */
export function cumulativeExpense(txs: StatTx[], days: DateKey[], today: DateKey, filter: StatFilter = {}): number[] {
  const map = byDay(txs, days, today, filter)
  const net = new Map<string, number>()
  return days.map((date) => {
    for (const tx of map.get(date) ?? []) addNet(net, tx)
    return clampedTotal(net)
  })
}

/** Days of the period that have started (all of them once it's over) — the divisor for "rata-rata per hari". */
export function elapsedDays(period: Period, today: DateKey): number {
  if (today < period.start) return 0
  const end = today < period.end ? today : period.end
  return diffDays(period.start, end) + 1
}

/** The day with the highest expense, or null when nothing was spent. */
export function peakDay(days: { date: DateKey; expense: number }[]): { date: DateKey; expense: number } | null {
  let peak: { date: DateKey; expense: number } | null = null
  for (const d of days) if (d.expense > 0 && (!peak || d.expense > peak.expense)) peak = d
  return peak
}

export const OTHER_SLICE = '__other__'

/** Keeps the top N categories and folds the rest into one "Lainnya" slice (never a generated colour). */
export function foldCategories(rows: { categoryId: string; amount: number }[], top: number) {
  if (rows.length <= top + 1) return rows
  const rest = rows.slice(top).reduce((s, r) => s + r.amount, 0)
  return [...rows.slice(0, top), { categoryId: OTHER_SLICE, amount: rest }]
}
