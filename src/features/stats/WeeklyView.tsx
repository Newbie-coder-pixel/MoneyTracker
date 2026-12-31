import { ChevronRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Category, Transaction } from '../../db/types'
import { useMoney } from '../../hooks/useMoney'
import { useToday } from '../../hooks/useToday'
import { eachDay, formatDayLong, formatWeekdayShort } from '../../lib/dates'
import { percentChange, periodLength, shiftWeek, type Period } from '../../lib/period'
import { dailyFlows, elapsedDays, expenseByCategory, flowTotals, peakDay } from '../../lib/stats'
import { CategoryBreakdown } from './CategoryBreakdown'
import { Card, ChangeBadge, ChartTooltip, Legend } from './chartParts'
import { reducedMotion } from './motion'
import { useChartColors } from './useChartColors'
import { useT } from '../../i18n/useT'

type Props = {
  period: Period
  txs: Transaction[]
  categories: Map<string, Category>
  walletId?: string
  /** Total monthly budget ÷ days in that month, if a total budget exists (PRD §9). */
  dailyTarget: number | null
}

export function WeeklyView({ period, txs, categories, walletId, dailyTarget }: Props) {
  const colors = useChartColors()
  const t = useT()
  const money = useMoney()
  const [showIncome, setShowIncome] = useState(false)
  const [selected, setSelected] = useState<number | null>(null)
  const today = useToday()

  const data = useMemo(() => {
    const filter = { walletId }
    const days = dailyFlows(txs, eachDay(period.start, period.end), today, filter).map((d) => ({ ...d, label: formatWeekdayShort(d.date) }))
    const totals = flowTotals(txs, period, today, filter)
    const previous = flowTotals(txs, shiftWeek(period, -1), today, filter)
    const elapsed = elapsedDays(period, today)
    return {
      days,
      total: totals.expense,
      average: elapsed ? Math.round(totals.expense / elapsed) : 0,
      peak: peakDay(days),
      change: percentChange(totals.expense, previous.expense),
      categories: expenseByCategory(txs, period, today, filter),
    }
  }, [txs, period, today, walletId])

  const pick = selected !== null ? data.days[selected] : null
  const drillDay = (date: string) => {
    const params = new URLSearchParams({ from: date, to: date })
    if (walletId) params.set('wallet', walletId)
    return `/riwayat?${params}`
  }

  return (
    <div className="space-y-4">
      <section className="card overflow-hidden">
        <div className="flex items-start justify-between gap-2 p-4">
          <div>
            <p className="label-caps">{t.stats.totalExpense}</p>
            <p className="mt-1 text-[1.75rem] leading-9 font-bold tracking-tight text-expense">{money.rupiah(data.total)}</p>
          </div>
          <ChangeBadge change={data.change} suffix="" />
        </div>
        <div className="grid grid-cols-2 divide-x divide-border border-t border-border text-[15px]">
          <div className="px-4 py-3">
            <p className="label-caps">{t.stats.average}</p>
            <p className="font-semibold tabular-nums">{t.stats.perDay(money.rupiah(data.average))}</p>
          </div>
          <div className="px-4 py-3">
            <p className="label-caps">{t.stats.peakDay}</p>
            <p className="font-semibold">{data.peak ? `${formatWeekdayShort(data.peak.date)} (${money.compact(data.peak.expense)})` : '–'}</p>
          </div>
        </div>
      </section>

      <Card
        title={t.stats.dailyExpense}
        aside={
          <label className="flex min-h-11 items-center gap-2 text-xs">
            <input type="checkbox" checked={showIncome} onChange={(e) => setShowIncome(e.target.checked)} className="size-4 accent-primary" />
            {t.types.income}
          </label>
        }
      >
        {showIncome && (
          <div className="mb-2">
            <Legend
              items={[
                { label: t.types.expense, color: colors.expense },
                { label: t.types.income, color: colors.income },
              ]}
            />
          </div>
        )}
        <div className="h-52">
          <ResponsiveContainer>
            <BarChart
              data={data.days}
              margin={{ top: 16, right: 4, bottom: 0, left: 0 }}
              barGap={2}
              onClick={(state: { activeIndex?: number | string | null; activeTooltipIndex?: number | string | null }) => {
                const index = Number(state?.activeIndex ?? state?.activeTooltipIndex)
                if (Number.isFinite(index)) setSelected(index === selected ? null : index)
              }}
            >
              <CartesianGrid vertical={false} stroke={colors.grid} strokeDasharray="3 3" />
              <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: colors.muted, fontSize: 12 }} />
              <YAxis width={40} tickLine={false} axisLine={false} tick={{ fill: colors.muted, fontSize: 11 }} tickFormatter={money.compact} />
              <Tooltip
                cursor={{ fill: colors.grid, opacity: 0.5 }}
                content={
                  <ChartTooltip
                    title={(_, d) => formatDayLong(String(d?.date))}
                    rows={(d) => [
                      { label: t.types.expense, value: Number(d.expense), color: colors.expense },
                      ...(showIncome ? [{ label: t.types.income, value: Number(d.income), color: colors.income }] : []),
                    ]}
                  />
                }
              />
              {dailyTarget !== null && (
                <ReferenceLine
                  y={dailyTarget}
                  stroke={colors.muted}
                  strokeDasharray="4 4"
                  ifOverflow="extendDomain"
                  label={{ value: t.stats.target(money.compact(dailyTarget)), position: 'insideTopRight', fill: colors.muted, fontSize: 11 }}
                />
              )}
              <Bar dataKey="expense" name={t.types.expense} fill={colors.expense} radius={[3, 3, 0, 0]} maxBarSize={22} isAnimationActive={!reducedMotion()} />
              {showIncome && (
                <Bar dataKey="income" name={t.types.income} fill={colors.income} radius={[3, 3, 0, 0]} maxBarSize={22} isAnimationActive={!reducedMotion()} />
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>
        {pick ? (
          <Link to={drillDay(pick.date)} className="mt-3 flex min-h-11 items-center gap-2 rounded-xl border border-border bg-surface-muted px-3 text-[13px]">
            <span className="flex-1">
              <b>{formatDayLong(pick.date)}</b> · {money.rupiah(pick.expense)}
            </span>
            <span className="font-semibold text-accent">{t.stats.seeTransactions}</span>
            <ChevronRight className="size-4 text-accent" aria-hidden="true" />
          </Link>
        ) : (
          <p className="mt-2 text-center text-xs text-text-muted">{t.stats.tapBar}</p>
        )}
      </Card>

      <CategoryBreakdown rows={data.categories} categories={categories} period={period} walletId={walletId} caption={t.dates.days(periodLength(period))} />
    </div>
  )
}
