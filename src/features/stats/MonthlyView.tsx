import { useMemo } from 'react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Budget, Category, Transaction, Wallet } from '../../db/types'
import { TOTAL_BUDGET_ID } from '../../db/types'
import { useMoney } from '../../hooks/useMoney'
import { useToday } from '../../hooks/useToday'
import { eachDay, formatDayLong } from '../../lib/dates'
import { isPerson } from '../../lib/people'
import { monthPeriodByKey, monthPeriodName, monthPeriodOf, monthPeriodShortName, percentChange, shiftMonthKey, type Period, type PeriodRule } from '../../lib/period'
import { cumulativeExpense, elapsedDays, expenseByCategory, flowTotals } from '../../lib/stats'
import { summarizeRange } from '../../lib/periodSummary'
import { CategoryBreakdown } from './CategoryBreakdown'
import { Card, ChangeBadge, ChartTooltip, Legend } from './chartParts'
import { reducedMotion } from './motion'
import { useChartColors } from './useChartColors'
import { useT } from '../../i18n/useT'

type Props = {
  period: Period
  startDay: PeriodRule
  txs: Transaction[]
  budgets: Budget[]
  categories: Map<string, Category>
  walletId?: string
  wallets?: Wallet[]
}

export function MonthlyView({ period, startDay, txs, budgets, categories, walletId, wallets }: Props) {
  const colors = useChartColors()
  const today = useToday()
  const t = useT()
  const money = useMoney()

  const data = useMemo(() => {
    const filter = { walletId }
    const previous = monthPeriodByKey(shiftMonthKey(period.key, -1), startDay)
    const totals = flowTotals(txs, period, today, filter)
    const prevTotals = flowTotals(txs, previous, today, filter)

    // Cumulative spend by day-of-period, with last month aligned by index (FR-5.2).
    const thisDays = eachDay(period.start, period.end)
    const thisCum = cumulativeExpense(txs, thisDays, today, filter)
    const prevCum = cumulativeExpense(txs, eachDay(previous.start, previous.end), today, filter)
    const line = thisDays.map((date, i) => ({
      day: i + 1,
      date,
      current: date <= today ? thisCum[i] : null,
      previous: prevCum[i] ?? null,
    }))

    const periodBudgets = budgets.filter((b) => b.period === period.key)
    const totalBudget =
      periodBudgets.find((b) => b.categoryId === TOTAL_BUDGET_ID)?.amount ??
      (periodBudgets.length ? periodBudgets.reduce((s, b) => s + b.amount, 0) : null)

    const trend = Array.from({ length: 6 }, (_, i) => {
      const p = monthPeriodByKey(shiftMonthKey(period.key, i - 5), startDay)
      const flows = flowTotals(txs, p, today, filter)
      return { key: p.key, label: monthPeriodShortName(p), income: flows.income, expense: flows.expense }
    })

    const elapsed = elapsedDays(period, today)
    return {
      elapsed,
      days: thisDays.length,
      totals,
      average: elapsed ? Math.round(totals.expense / elapsed) : 0,
      change: percentChange(totals.expense, prevTotals.expense),
      line,
      previousName: monthPeriodName(previous),
      totalBudget,
      periodBudgets,
      trend,
      categories: expenseByCategory(txs, period, today, filter),
    }
  }, [txs, budgets, period, startDay, today, walletId])

  const name = monthPeriodName(period)

  // The real wallet balance (same as Riwayat's Saldo akhir), instead of a "selisih"
  // that people mistook for it. The current period's value is what's in the wallets now.
  const balance = useMemo(
    () => (wallets ? summarizeRange(wallets, txs, { start: period.start, end: period.end }, today, walletId).closing : null),
    [wallets, txs, period, today, walletId],
  )
  const isCurrent = period.key === monthPeriodOf(today, startDay).key
  const isMinus = balance !== null && balance < 0 && !money.hidden
  // With someone it is what is still owed and no money in a wallet, so the label says who owes whom (FR-11.7).
  const owedLabel = money.hidden || !balance ? t.people.title : balance > 0 ? t.people.owedToMe : t.people.iOweAll
  const ofPerson = isPerson(wallets?.find((w) => w.id === walletId))

  return (
    <div className="space-y-4">
      <section className="card grid grid-cols-2 overflow-hidden [&>div:nth-child(-n+2)]:border-b [&>div:nth-child(odd)]:border-r">
        <Stat label={t.types.income} value={money.received(data.totals.income)} className="text-income" />
        <Stat label={t.types.expense} value={money.spent(data.totals.expense)} className="text-expense" />
        <Stat
          label={ofPerson ? owedLabel : t.stats.remainingBalance}
          value={balance === null ? '…' : money.rupiah(ofPerson ? Math.abs(balance) : balance)}
          hint={!isCurrent ? t.stats.endOfPeriod : ofPerson ? undefined : t.stats.walletNow}
          className={isMinus ? 'text-expense' : ''}
        />
        <Stat
          label={t.stats.dailyAverage}
          value={money.rupiah(data.average)}
          hint={data.elapsed ? t.stats.averageHint(data.elapsed, data.elapsed < data.days) : undefined}
        />
        <div className="col-span-2 flex justify-center border-t border-border py-3">
          <ChangeBadge change={data.change} suffix={t.stats.fromLastMonth} />
        </div>
      </section>

      <Card title={t.stats.cumulative}>
        <div className="mb-2">
          <Legend
            items={[
              { label: name, color: colors.expense },
              { label: data.previousName, color: colors.muted },
              ...(data.totalBudget !== null ? [{ label: t.stats.budgetLegend(money.compact(data.totalBudget)), color: colors.muted, dashed: true }] : []),
            ]}
          />
        </div>
        <div className="h-56">
          <ResponsiveContainer>
            <LineChart data={data.line} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke={colors.grid} strokeDasharray="3 3" />
              <XAxis
                dataKey="day"
                tickLine={false}
                axisLine={false}
                ticks={[1, 8, 15, 22, data.line.length]}
                tick={{ fill: colors.muted, fontSize: 11 }}
                tickFormatter={(d: number) => t.dates.dayOfMonth(Number(data.line[d - 1]?.date.slice(8)))}
              />
              <YAxis width={40} tickLine={false} axisLine={false} tick={{ fill: colors.muted, fontSize: 11 }} tickFormatter={money.compact} />
              <Tooltip
                cursor={{ stroke: colors.muted, strokeWidth: 1 }}
                content={
                  <ChartTooltip
                    title={(d) => formatDayLong(String(d.date))}
                    rows={(d) => [
                      ...(d.current !== null ? [{ label: name, value: Number(d.current), color: colors.expense }] : []),
                      ...(d.previous !== null ? [{ label: data.previousName, value: Number(d.previous), color: colors.muted }] : []),
                    ]}
                  />
                }
              />
              {data.totalBudget !== null && <ReferenceLine y={data.totalBudget} stroke={colors.muted} strokeDasharray="4 4" ifOverflow="extendDomain" />}
              <Line type="monotone" dataKey="previous" stroke={colors.muted} strokeWidth={2} strokeOpacity={0.6} dot={false} isAnimationActive={!reducedMotion()} />
              <Line type="monotone" dataKey="current" stroke={colors.expense} strokeWidth={2} dot={false} activeDot={{ r: 5, stroke: colors.surface, strokeWidth: 2 }} connectNulls={false} isAnimationActive={!reducedMotion()} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <CategoryBreakdown
        rows={data.categories}
        categories={categories}
        period={period}
        walletId={walletId}
        budgets={data.periodBudgets}
        caption={name.split(' ')[0]}
      />

      <Card title={t.stats.trend}>
        <div className="mb-2">
          <Legend
            items={[
              { label: t.types.income, color: colors.income },
              { label: t.types.expense, color: colors.expense },
            ]}
          />
        </div>
        <div className="h-52">
          <ResponsiveContainer>
            <BarChart data={data.trend} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barGap={2}>
              <CartesianGrid vertical={false} stroke={colors.grid} strokeDasharray="3 3" />
              <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: colors.muted, fontSize: 12 }} />
              <YAxis width={40} tickLine={false} axisLine={false} tick={{ fill: colors.muted, fontSize: 11 }} tickFormatter={money.compact} />
              <Tooltip
                cursor={{ fill: colors.grid, opacity: 0.5 }}
                content={
                  <ChartTooltip
                    title={(d) => monthPeriodName(monthPeriodByKey(String(d.key), startDay))}
                    rows={(d) => [
                      { label: t.types.income, value: Number(d.income), color: colors.income },
                      { label: t.types.expense, value: Number(d.expense), color: colors.expense },
                    ]}
                  />
                }
              />
              <Bar dataKey="income" fill={colors.income} radius={[3, 3, 0, 0]} maxBarSize={14} isAnimationActive={!reducedMotion()} />
              <Bar dataKey="expense" fill={colors.expense} radius={[3, 3, 0, 0]} maxBarSize={14} isAnimationActive={!reducedMotion()} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        {/* The chart's text view. No "selisih" column: the user asked to drop selisih (it read as a balance). */}
        <table className="mt-3 w-full text-sm">
          <caption className="sr-only">{t.stats.trendCaption}</caption>
          <thead className="label-caps">
            <tr>
              <th className="py-1 text-left font-semibold">{t.stats.month}</th>
              <th className="py-1 text-right font-semibold">{t.stats.in}</th>
              <th className="py-1 text-right font-semibold">{t.stats.out}</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {data.trend.map((m) => (
              <tr key={m.key} className="border-t border-border">
                <td className="py-1.5">{m.label}</td>
                <td className="py-1.5 text-right text-income">{money.compact(m.income)}</td>
                <td className="py-1.5 text-right text-expense">{money.compact(m.expense)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  )
}

function Stat({ label, value, hint, className = '' }: { label: string; value: string; hint?: string; className?: string }) {
  return (
    <div className="border-border px-4 py-3">
      <p className="label-caps">{label}</p>
      <p className={`mt-0.5 truncate text-[15px] font-semibold ${className}`}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-text-muted">{hint}</p>}
    </div>
  )
}
