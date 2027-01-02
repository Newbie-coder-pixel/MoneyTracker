import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronLeft, ChevronRight, Download, ReceiptText, Search, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { AppHeader } from '../../components/AppHeader'
import { AsyncButton } from '../../components/AsyncButton'
import { EmptyState } from '../../components/EmptyState'
import { ErrorNote } from '../../components/ErrorNote'
import { PageLoading } from '../../components/PageLoading'
import { DateInput, FieldProblem, inputClass } from '../../components/Pickers'
import { Sheet } from '../../components/Sheet'
import { useAmountText } from '../../components/useAmountText'
import { useCategories, useCategoryMap, useWalletMap, useWallets } from '../../db/hooks'
import { db } from '../../db/schema'
import { setPeriodStart } from '../../db/payday'
import { useSettings } from '../../db/settings'
import type { TransactionType } from '../../db/types'
import { useMoney } from '../../hooks/useMoney'
import { useToday } from '../../hooks/useToday'
import { useT } from '../../i18n/useT'
import { eachDay, formatDayLong, formatDayShort } from '../../lib/dates'
import { advancedFilterCount, compareNewestFirst, filterFromParams, filterToParams, filterTransactions, groupByDay, limitGroups, narrowedBy, type TxFilter } from '../../lib/filter'
import { isPerson } from '../../lib/people'
import { monthPeriodLabel, monthPeriodName, overrideRange, periodConfig, scheduledStart, shiftMonthKey, type Period, type PeriodRule } from '../../lib/period'
import { summarizeRange, type RangeSummary } from '../../lib/periodSummary'
import { amountProblem, dateProblem } from '../../lib/validation'
import { sumFlows } from '../../lib/stats'
import { computeBalances, totalBalance } from '../../lib/balance'
import { summaryText, type SummaryText } from './summaryText'
import { SelectField } from '../../components/SelectField'
import { showToast } from '../../components/toast'
import { exportPath } from '../backup/exportLink'
import { walletOptions } from '../people/walletOptions'
import { ALL_TIME, balanceRange, PERIOD_PARAM, resolveScope, scopeRange, type HistoryScope } from './historyScope'
import { TransactionRow } from './TransactionRow'
import { useTransactionSheet } from './useTransactionSheet'

const PAGE_SIZE = 50

const MULTI_CATEGORIES = '__multi__'
const TYPE_CHIPS: (TransactionType | undefined)[] = [undefined, 'expense', 'income', 'transfer', 'refund']

export function HistoryPage() {
  const [params, setParams] = useSearchParams()
  const filter = useMemo(() => filterFromParams(params), [params])
  const categories = useCategoryMap()
  const wallets = useWalletMap()
  const sheet = useTransactionSheet()
  const t = useT()
  const money = useMoney()
  const [filterOpen, setFilterOpen] = useState(false)
  const [visible, setVisible] = useState(PAGE_SIZE)
  const [search, setSearch] = useState(filter.q ?? '')

  const settings = useSettings()
  const allWallets = useLiveQuery(() => db.wallets.toArray())
  // The period whose start is being changed; kept as it was, a new one can begin meanwhile.
  const [movingStart, setMovingStart] = useState<Period | null>(null)
  const today = useToday()
  const rule = useMemo<PeriodRule>(() => (settings ? periodConfig(settings) : 1), [settings])

  // Riwayat follows the payday period by default; a filter date range or "Semua waktu" overrides it.
  const periodParam = params.get(PERIOD_PARAM)
  const scope = useMemo(() => resolveScope(periodParam, filter, rule, today), [periodParam, filter, rule, today])
  const range = useMemo(() => scopeRange(scope), [scope])

  const all = useLiveQuery(() => db.transactions.toArray())
  const results = useMemo(() => {
    if (!all) return undefined
    const personName = (id: string) => (isPerson(wallets.get(id)) ? wallets.get(id)?.name : undefined)
    return filterTransactions(all, { ...filter, ...range }, (id) => categories.get(id)?.name, personName).sort(compareNewestFirst)
  }, [all, filter, categories, wallets, range])

  // What someone owes is on their own page, in words: a "Saldo akhir" here would read as money (FR-11.7).
  const ofPerson = isPerson(allWallets?.find((w) => w.id === filter.walletId))
  const balances = useMemo(() => (ofPerson ? null : balanceRange(scope, filter)), [ofPerson, scope, filter])
  const summary = useMemo(
    () => (balances && all && allWallets ? summarizeRange(allWallets, all, balances, today, filter.walletId) : null),
    [all, allWallets, balances, today, filter.walletId],
  )
  const text = useMemo(() => {
    if (!summary || !all || !allWallets) return null
    return summaryText({
      scope,
      rule,
      // Hidden, the text about it doesn't say either that it is below 0.
      opening: money.hidden ? 0 : summary.opening,
      closing: summary.closing,
      walletFiltered: !!filter.walletId,
      homeTotal: totalBalance(allWallets, computeBalances(allWallets, all, today)),
    })
  }, [summary, all, allWallets, filter.walletId, scope, rule, today, money.hidden])

  const applyFilter = (next: TxFilter) => {
    setParams(filterToParams(next, params), { replace: true })
    setVisible(PAGE_SIZE)
  }

  /** `null` = the current period (keeps the URL clean). */
  const setPeriod = (value: string | null) => {
    const next = new URLSearchParams(params)
    if (value === null || (scope.kind === 'period' && value === scope.currentKey)) next.delete(PERIOD_PARAM)
    else next.set(PERIOD_PARAM, value)
    setParams(next, { replace: true })
    setVisible(PAGE_SIZE)
  }

  // Debounce typing into the URL.
  const searchTimer = useRef<number | undefined>(undefined)
  const onSearch = (value: string) => {
    setSearch(value)
    window.clearTimeout(searchTimer.current)
    searchTimer.current = window.setTimeout(() => applyFilter({ ...filter, q: value || undefined }), 250)
  }

  // Infinite scroll: load the next 50 when the sentinel comes into view (FR-4.2). Watched anew after each
  // 50: when the page goes straight on to its end, as on the way back to a place far down, it never left the view.
  const sentinel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = sentinel.current
    if (!el) return
    const observer = new IntersectionObserver((entries) => entries[0].isIntersecting && setVisible((v) => v + PAGE_SIZE), { rootMargin: '400px' })
    observer.observe(el)
    return () => observer.disconnect()
  }, [results, visible])

  // Day subtotals and the card both use the shared spending rule (`sumFlows`), so they
  // match Statistik for the same transactions. "Terjadwal" ones are listed but add nothing yet.
  const allGroups = useMemo(() => groupByDay(results ?? [], today), [results, today])
  const groups = useMemo(() => limitGroups(allGroups, visible), [allGroups, visible])
  const totals = useMemo(() => sumFlows(results ?? [], today), [results, today])

  const advanced = advancedFilterCount(filter)

  return (
    <>
      <AppHeader
        title={t.nav.history}
        eyebrow={results ? t.history.records(results.length) : undefined}
        actions={
          <Link to={exportPath({ ...range, walletId: filter.walletId, narrowed: narrowedBy(filter) })} aria-label={t.history.export} className="grid size-11 shrink-0 place-items-center rounded-full glass active:bg-surface-muted">
            <Download className="size-5" strokeWidth={1.75} aria-hidden="true" />
          </Link>
        }
      />
      <main className="space-y-3 p-4">
        <div className="flex gap-2">
          <label className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-xl glass px-4 field-ring">
            <Search className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
            <span className="sr-only">{t.history.search}</span>
            <input
              type="search"
              value={search}
              onChange={(e) => onSearch(e.target.value)}
              placeholder={t.history.searchPlaceholder}
              className="min-w-0 flex-1 bg-transparent py-3 outline-none"
            />
          </label>
          <button
            type="button"
            onClick={() => setFilterOpen(true)}
            aria-label={advanced ? t.history.filterActive(advanced) : t.history.filter}
            className={`flex min-h-12 shrink-0 items-center gap-2 rounded-xl px-4 text-sm font-semibold ${advanced ? 'glass-ink' : 'glass'}`}
          >
            <SlidersHorizontal className="size-4" aria-hidden="true" />
            {t.history.filter}
            {advanced > 0 && <span aria-hidden="true">· {advanced}</span>}
          </button>
        </div>

        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
          {TYPE_CHIPS.map((type) => {
            const active = filter.type === type
            return (
              <button
                key={type ?? 'all'}
                type="button"
                aria-pressed={active}
                onClick={() => applyFilter({ ...filter, type })}
                className={`min-h-11 shrink-0 rounded-full px-4 text-[13px] ${active ? 'glass-ink font-semibold' : 'glass font-medium text-text-muted'}`}
              >
                {type ? t.types[type] : t.common.all}
              </button>
            )
          })}
        </div>

        {scope.kind !== 'custom' && <PeriodNav scope={scope} onChange={setPeriod} onEditStart={setMovingStart} />}

        <SummaryCard totals={summary ?? totals} summary={summary} text={text} />

        {advanced > 0 && (
          <div className="flex flex-wrap gap-2 text-sm">
            {filter.from || filter.to ? (
              <ActiveChip
                label={`${filter.from ? formatDayShort(filter.from) : '…'} – ${filter.to ? formatDayShort(filter.to) : '…'}`}
                onClear={() => applyFilter({ ...filter, from: undefined, to: undefined })}
              />
            ) : null}
            {filter.categoryIds?.length ? (
              <ActiveChip
                label={filter.categoryIds.length === 1 ? (categories.get(filter.categoryIds[0])?.name ?? t.common.category) : t.stats.categoryCount(filter.categoryIds.length)}
                onClear={() => applyFilter({ ...filter, categoryIds: undefined })}
              />
            ) : null}
            {filter.walletId && <ActiveChip label={wallets.get(filter.walletId)?.name ?? t.common.wallet} onClear={() => applyFilter({ ...filter, walletId: undefined })} />}
            {(filter.min !== undefined || filter.max !== undefined) && (
              <ActiveChip
                label={`Rp ${filter.min !== undefined ? money.number(filter.min) : '0'} – ${filter.max !== undefined ? money.number(filter.max) : '∞'}`}
                onClear={() => applyFilter({ ...filter, min: undefined, max: undefined })}
              />
            )}
          </div>
        )}

        {!results ? (
          <PageLoading />
        ) : results.length === 0 ? (
          <>
          <EmptyState
            icon={ReceiptText}
            message={
              !all?.length
                ? t.common.noTransactionsYet
                : scope.kind === 'period'
                  ? t.history.emptyPeriod(monthPeriodLabel(scope.period), !!(filter.q || advanced || filter.type))
                  : t.history.emptyFilter
            }
          />
          {all?.length && scope.kind === 'period' ? (
            <button type="button" onClick={() => setPeriod(ALL_TIME)} className="mx-auto flex min-h-11 items-center rounded-full glass px-4 text-sm font-semibold">
              {t.history.searchAllTime}
            </button>
          ) : null}
          </>
        ) : (
          groups.map((group) => (
            <section key={group.date}>
              <h2 className="flex items-baseline justify-between gap-3 pt-2 pb-2">
                <span className="label-caps">
                  {group.date === today ? t.history.todayPrefix : ''}
                  {formatDayLong(group.date)}
                </span>
                <span className="flex gap-2 text-[13px] font-semibold">
                  {group.expense > 0 && <span className="text-expense">{money.spent(group.expense)}</span>}
                  {group.income > 0 && <span className="text-income">{money.received(group.income)}</span>}
                </span>
              </h2>
              <ul className="card divide-y divide-border overflow-hidden">
                {group.txs.map((tx) => (
                  <TransactionRow key={tx.id} tx={tx} categories={categories} wallets={wallets} onOpen={sheet.openEdit} />
                ))}
              </ul>
            </section>
          ))
        )}
        {results && visible < results.length && <div ref={sentinel} className="h-10" aria-hidden="true" />}
      </main>

      <FilterSheet open={filterOpen} filter={filter} onClose={() => setFilterOpen(false)} onApply={applyFilter} />
      <PeriodStartSheet period={movingStart} rule={rule} onClose={() => setMovingStart(null)} />
    </>
  )
}

/** ‹ Desember 2026 › with the period's dates; next is disabled at the current period. */
function PeriodNav({ scope, onChange, onEditStart }: { scope: Exclude<HistoryScope, { kind: 'custom' }>; onChange: (value: string | null) => void; onEditStart: (period: Period) => void }) {
  const t = useT()
  const arrow = 'grid size-11 shrink-0 place-items-center rounded-full glass disabled:opacity-40'
  const link = 'min-h-11 text-[13px] font-semibold text-accent'
  if (scope.kind === 'all') {
    return (
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold">{t.history.allTime}</p>
        <button type="button" onClick={() => onChange(null)} className={link}>
          {t.history.backToCurrent}
        </button>
      </div>
    )
  }
  const { period } = scope
  return (
    <div>
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => onChange(shiftMonthKey(period.key, -1))} aria-label={t.common.prevPeriod} className={arrow}>
          <ChevronLeft className="size-5" aria-hidden="true" />
        </button>
        <div className="min-w-0 flex-1 text-center">
          <p className="font-semibold">{monthPeriodName(period)}</p>
          <p className="text-xs text-text-muted">
            {formatDayShort(period.start)} – {formatDayShort(period.end)}
          </p>
        </div>
        <button type="button" onClick={() => onChange(shiftMonthKey(period.key, 1))} disabled={scope.isCurrent} aria-label={t.common.nextPeriod} className={arrow}>
          <ChevronRight className="size-5" aria-hidden="true" />
        </button>
      </div>
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => onChange(ALL_TIME)} className={link}>
          {t.history.allTime}
        </button>
        <button type="button" onClick={() => onEditStart(period)} className={link}>
          {t.history.paidOtherDay}
        </button>
      </div>
    </div>
  )
}

/**
 * Reads top to bottom as the sum it is: sisa bulan lalu + pemasukan − pengeluaran
 * (± utang piutang ± lainnya) = saldo akhir. Pemasukan comes first, in the same order as Statistik.
 */
function SummaryCard({ totals, summary, text }: { totals: { income: number; expense: number }; summary: RangeSummary | null; text: SummaryText | null }) {
  const t = useT()
  const money = useMoney()
  const tone = (n: number) => (n < 0 && !money.hidden ? 'text-expense' : '')
  return (
    <section aria-label={t.history.summary} className="card divide-y divide-border">
      {summary && text && (
        <BalanceRow label={text.openingLabel} hint={text.openingHint} value={money.rupiah(summary.opening)} valueClass={tone(summary.opening)} />
      )}
      <div className="grid grid-cols-2 divide-x divide-border py-3">
        <div className="px-4">
          <p className="label-caps">{t.types.income}</p>
          <p className="truncate font-semibold text-income">{money.received(totals.income)}</p>
        </div>
        <div className="px-4">
          <p className="label-caps">{t.types.expense}</p>
          <p className="truncate font-semibold text-expense">{money.spent(totals.expense)}</p>
        </div>
      </div>
      {summary && summary.people !== 0 && <BalanceRow label={t.people.title} hint={t.people.movedHint} value={money.signed(summary.people)} />}
      {summary && summary.other !== 0 && (
        <BalanceRow label={t.history.adjustmentsOther} hint={t.history.adjustmentsHint} value={money.signed(summary.other)} />
      )}
      {summary && text && <BalanceRow label={text.closingLabel} hint={text.closingHint} value={money.rupiah(summary.closing)} valueClass={tone(summary.closing)} strong />}
    </section>
  )
}

function BalanceRow({ label, value, hint, strong, valueClass = '' }: { label: string; value: string; hint?: string; strong?: boolean; valueClass?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 px-4 py-3">
      <span className="min-w-0">
        <span className="label-caps block">{label}</span>
        {hint && <span className="block text-xs text-text-muted">{hint}</span>}
      </span>
      <span className={`shrink-0 ${strong ? 'text-lg font-bold' : 'font-semibold'} ${valueClass}`}>{value}</span>
    </div>
  )
}

/** Moves one period's start (salary paid early before a holiday, or late), within ±7 days. */
function PeriodStartSheet({ period, rule, onClose }: { period: Period | null; rule: PeriodRule; onClose: () => void }) {
  const t = useT()
  return (
    <Sheet open={!!period} onClose={onClose} title={t.history.paidOtherDay} subtitle={period ? monthPeriodName(period) : undefined}>
      {period && <PeriodStartForm period={period} rule={rule} onClose={onClose} />}
    </Sheet>
  )
}

function PeriodStartForm({ period, rule, onClose }: { period: Period; rule: PeriodRule; onClose: () => void }) {
  const scheduled = scheduledStart(period.key, rule)
  const { min, max } = overrideRange(period.key, rule)
  const [start, setStart] = useState(period.start)
  const [saving, setSaving] = useState(false)
  const t = useT()

  const save = async (value: string | undefined) => {
    // One save at a time across both buttons.
    if (saving) return
    setSaving(true)
    try {
      await setPeriodStart(period.key, value)
      showToast(t.history.periodStarts(monthPeriodName(period), formatDayShort(value ?? scheduled)))
      onClose()
    } catch (e) {
      showToast(e instanceof Error ? e.message : t.common.saveFailed)
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-text-muted">{t.history.periodStartHelp}</p>
      <SelectField
        label={t.history.periodStart}
        value={start}
        onChange={setStart}
        options={eachDay(min, max).map((d) => ({ value: d, label: formatDayLong(d), detail: d === scheduled ? t.history.scheduled : undefined }))}
      />
      <div className="grid grid-cols-2 gap-2">
        <AsyncButton
          disabled={period.start === scheduled}
          onClick={() => save(undefined)}
          className="flex min-h-12 items-center justify-center rounded-full border border-border font-semibold active:bg-surface-muted disabled:opacity-50"
        >
          {t.history.followSchedule}
        </AsyncButton>
        <AsyncButton
          disabled={start === period.start}
          onClick={() => save(start)}
          className="flex min-h-12 items-center justify-center rounded-full bg-primary font-semibold text-on-primary disabled:opacity-60"
        >
          {t.common.save}
        </AsyncButton>
      </div>
    </div>
  )
}

function ActiveChip({ label, onClear }: { label: string; onClear: () => void }) {
  const t = useT()
  return (
    <span className="flex min-h-9 items-center gap-1 rounded-full border border-border bg-surface-muted pr-1 pl-3 text-[13px]">
      {label}
      <button type="button" onClick={onClear} aria-label={t.history.removeFilter(label)} className="grid size-8 place-items-center rounded-full">
        <X className="size-4" aria-hidden="true" />
      </button>
    </span>
  )
}

function FilterSheet({ open, filter, onClose, onApply }: { open: boolean; filter: TxFilter; onClose: () => void; onApply: (f: TxFilter) => void }) {
  const t = useT()
  return (
    <Sheet open={open} onClose={onClose} title={t.history.filter}>
      {open && <FilterForm filter={filter} onClose={onClose} onApply={onApply} />}
    </Sheet>
  )
}

function FilterForm({ filter, onClose, onApply }: { filter: TxFilter; onClose: () => void; onApply: (f: TxFilter) => void }) {
  const categories = useCategories() ?? []
  const wallets = useWallets() ?? []
  const [draft, setDraft] = useState(filter)
  const [error, setError] = useState<string | null>(null)
  const t = useT()
  // The labels are small caps; the controls inside them go back to body text.
  const field = `${inputClass} text-base font-normal tracking-normal text-text normal-case`

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        <label className="label-caps">
          {t.history.fromDate}
          <DateInput value={draft.from ?? ''} onChange={(e) => setDraft({ ...draft, from: e.target.value || undefined })} className={field} />
        </label>
        <label className="label-caps">
          {t.history.toDate}
          <DateInput value={draft.to ?? ''} onChange={(e) => setDraft({ ...draft, to: e.target.value || undefined })} className={field} />
        </label>
      </div>
      <SelectField
        label={t.common.category}
        value={draft.categoryIds?.length === 1 ? draft.categoryIds[0] : draft.categoryIds?.length ? MULTI_CATEGORIES : ''}
        onChange={(v) => setDraft({ ...draft, categoryIds: v === MULTI_CATEGORIES ? filter.categoryIds : v ? [v] : undefined })}
        options={[
          { value: '', label: t.common.allCategories },
          // Several categories only come from Statistik's "Lainnya" slice; keep them selectable as one choice.
          ...(filter.categoryIds && filter.categoryIds.length > 1 ? [{ value: MULTI_CATEGORIES, label: t.stats.categoryCount(filter.categoryIds.length) }] : []),
          ...(['expense', 'income'] as const).flatMap((kind) =>
            categories
              .filter((c) => c.kind === kind)
              .map((c) => ({ value: c.id, label: c.name, color: c.color, detail: c.archived ? t.common.archivedTag : undefined, group: t.types[kind] })),
          ),
        ]}
      />
      <SelectField
        label={t.common.wallet}
        value={draft.walletId ?? ''}
        onChange={(v) => setDraft({ ...draft, walletId: v || undefined })}
        options={[{ value: '', label: t.common.allWallets }, ...walletOptions(wallets, t.people.group, (w) => ({ detail: w.archived ? t.common.archivedTag : undefined }))]}
      />
      <div className="grid grid-cols-2 gap-2">
        <LimitField label={t.history.minAmount} value={draft.min} onChange={(min) => setDraft({ ...draft, min })} placeholder="0" className={field} />
        <LimitField label={t.history.maxAmount} value={draft.max} onChange={(max) => setDraft({ ...draft, max })} placeholder={t.history.noLimit} className={field} />
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => {
            onApply({ q: filter.q, type: filter.type })
            onClose()
          }}
          className="min-h-12 rounded-full border border-border font-semibold active:bg-surface-muted"
        >
          {t.history.reset}
        </button>
        <button
          type="button"
          onClick={() => {
            const problem = dateProblem(draft.from, draft.to) ?? amountProblem(draft.min, draft.max)
            if (problem) return setError(problem)
            onApply(draft)
            onClose()
          }}
          className="min-h-12 rounded-full bg-primary font-semibold text-on-primary"
        >
          {t.history.apply}
        </button>
      </div>
    </div>
  )
}

/** The lowest or highest amount to show; empty is no limit. */
function LimitField({ label, value, onChange, placeholder, className }: { label: string; value?: number; onChange: (limit: number | undefined) => void; placeholder: string; className: string }) {
  const { input, problem, problemId } = useAmountText(value ?? 0, (n) => onChange(n === 0 ? undefined : n))
  return (
    <label className="label-caps">
      {label}
      <input placeholder={placeholder} {...input} className={className} />
      <FieldProblem id={problemId}>{problem}</FieldProblem>
    </label>
  )
}
