import { ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Pie, PieChart, ResponsiveContainer } from 'recharts'
import { IconBadge } from '../../components/IconBadge'
import type { Budget, Category } from '../../db/types'
import { useMoney } from '../../hooks/useMoney'
import { budgetLevel, budgetPercent } from '../../lib/budget'
import type { Period } from '../../lib/period'
import { foldCategories, OTHER_SLICE, percentOf, percentText } from '../../lib/stats'
import { Card } from './chartParts'
import { sliceAt } from './donut'
import { reducedMotion } from './motion'
import { useChartColors } from './useChartColors'
import { categoryDrillPath } from './drill'
import { useT } from '../../i18n/useT'

const OTHER_COLOR = '#78716c'
const LEVEL_BAR = { safe: 'bg-accent', warning: 'bg-warning', over: 'bg-expense' }

type Props = {
  rows: { categoryId: string; amount: number }[]
  categories: Map<string, Category>
  period: Period
  walletId?: string
  /** Monthly view shows each category's budget progress (FR-5.2). */
  budgets?: Budget[]
  caption: string
}

/**
 * Donut of expense per category plus the ranked list. A tap on a slice says in the ring what it is, and
 * the row below it opens its transactions in Riwayat, as the list does right away (FR-5.1, FR-5.5).
 */
export function CategoryBreakdown({ rows, categories, period, walletId, budgets, caption }: Props) {
  const colors = useChartColors()
  const navigate = useNavigate()
  const t = useT()
  const money = useMoney()
  const [picked, setPicked] = useState<string | null>(null)
  const donut = useRef<HTMLDivElement>(null)
  const total = rows.reduce((s, r) => s + r.amount, 0)
  // Top 5 slices; the tail folds into one gray "Lainnya" slice. The list below stays complete.
  const slices = foldCategories(rows, 5).map((r) => {
    const c = categories.get(r.categoryId)
    return {
      ...r,
      name: r.categoryId === OTHER_SLICE ? t.stats.otherCategories : (c?.name ?? t.common.category),
      share: percentText(percentOf(r.amount, total), r.amount),
      fill: r.categoryId === OTHER_SLICE ? OTHER_COLOR : (c?.color ?? OTHER_COLOR),
    }
  })
  const pick = slices.find((s) => s.categoryId === picked)

  // A tap on anything else gives the total back. Not a touch, or a finger that scrolls would do it too.
  useEffect(() => {
    if (picked === null) return
    const clear = (e: MouseEvent) => {
      if (!donut.current?.contains(e.target as Node)) setPicked(null)
    }
    document.addEventListener('click', clear)
    return () => document.removeEventListener('click', clear)
  }, [picked])

  // The folded slice opens the categories it holds, not every expense.
  const pathOf = (categoryId: string) => {
    const shown = new Set(slices.map((s) => s.categoryId))
    const ids = categoryId === OTHER_SLICE ? rows.filter((r) => !shown.has(r.categoryId)).map((r) => r.categoryId) : [categoryId]
    return categoryDrillPath(period, ids, walletId)
  }
  const pickPath = pick && pathOf(pick.categoryId)

  if (!rows.length) {
    return (
      <Card title={t.stats.byCategory}>
        <p className="py-8 text-center text-sm text-text-muted">{t.stats.noExpense}</p>
      </Card>
    )
  }

  return (
    <Card title={t.stats.byCategory} aside={<span className="text-xs text-text-muted">{t.stats.categoryCount(rows.length)}</span>}>
      <div className="relative mx-auto h-56 max-w-64">
        {/* A screen reader can't tap a slice, so it gets all of them at once. */}
        <div role="img" aria-label={`${t.stats.byCategory}: ${slices.map((s) => `${s.name} ${s.share}, ${money.rupiah(s.amount)}`).join('; ')}`} className="h-full">
          <ResponsiveContainer>
            <PieChart accessibilityLayer={false}>
              <Pie
                data={slices.map((s) => ({ ...s, fillOpacity: !pick || s === pick ? 1 : 0.3 }))}
                dataKey="amount"
                nameKey="name"
                innerRadius="72%"
                outerRadius="100%"
                startAngle={90}
                endAngle={-270}
                stroke={colors.surface}
                strokeWidth={2}
                rootTabIndex={-1}
                isAnimationActive={!reducedMotion()}
              />
            </PieChart>
          </ResponsiveContainer>
        </div>
        {/* This takes the taps, and not the slices: while they come in, Recharts replaces them in every frame, and a tap is lost. */}
        <div
          ref={donut}
          onClick={(e) => {
            const hit = slices[sliceAt(e, e.currentTarget.getBoundingClientRect(), slices.map((s) => s.amount))]
            setPicked(hit && hit !== pick ? hit.categoryId : null)
          }}
          className="absolute inset-0 grid cursor-pointer place-items-center text-center select-none"
        >
          {/* Two lines of a name are as much as fits in the ring, and no wider than this. */}
          <div className="max-w-32">
            <p className="line-clamp-2 text-xs wrap-anywhere text-text-muted">{pick ? pick.name : t.stats.total}</p>
            <p className="text-xl font-bold tracking-tight">Rp {money.compact(pick ? pick.amount : total)}</p>
            <p className="text-xs text-text-muted">{pick ? t.stats.ofTotal(pick.share) : caption}</p>
          </div>
        </div>
      </div>
      {/* As high with a row as without one, or the list would jump with every tap. */}
      <div className="mt-3 grid h-13 grid-cols-1 items-center">
        {pickPath ? (
          <Link to={pickPath} className="flex h-full items-center gap-2 rounded-xl border border-border bg-surface-muted px-3 text-[13px]">
            <span className="min-w-0 flex-1">
              <b className="block truncate">{pick.name}</b>
              <span className="block">{money.rupiah(pick.amount)}</span>
            </span>
            <span className="shrink-0 font-semibold text-accent">{t.stats.seeTransactions}</span>
            <ChevronRight className="size-4 shrink-0 text-accent" aria-hidden="true" />
          </Link>
        ) : (
          !pick && <p className="text-center text-xs text-text-muted">{t.stats.tapSlice}</p>
        )}
      </div>

      <ul className="mt-4 divide-y divide-border border-t border-border">
        {rows.map((row) => {
          const c = categories.get(row.categoryId)
          const budget = budgets?.find((b) => b.categoryId === row.categoryId)
          const pct = percentOf(row.amount, total)
          const path = pathOf(row.categoryId)
          return (
            <li key={row.categoryId}>
              <button type="button" disabled={!path} onClick={() => path && navigate(path)} className="w-full py-3 text-left active:bg-surface-muted">
                <span className="flex items-center gap-3">
                  <IconBadge icon={c?.icon ?? 'ellipsis'} color={c?.color ?? OTHER_COLOR} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold">{c?.name ?? t.common.category}</span>
                    <span className="block text-xs text-text-muted">
                      {budget
                        ? t.stats.ofBudget(money.rupiah(row.amount), money.rupiah(budget.amount), t.stats.levels[budgetLevel(row.amount, budget.amount)])
                        : t.stats.ofTotal(percentText(pct, row.amount))}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-[15px] font-semibold">{budget ? percentText(budgetPercent(row.amount, budget.amount), row.amount) : money.rupiah(row.amount)}</span>
                  </span>
                </span>
                <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-surface-muted">
                  {budget ? (
                    <span
                      className={`block h-full rounded-full ${LEVEL_BAR[budgetLevel(row.amount, budget.amount)]}`}
                      style={{ width: `${Math.min(100, budgetPercent(row.amount, budget.amount))}%` }}
                    />
                  ) : (
                    <span className="block h-full rounded-full" style={{ width: `${pct}%`, background: c?.color ?? OTHER_COLOR }} />
                  )}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
