import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronLeft, ChevronRight, Download, ReceiptText, Search, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { AppHeader } from '../../components/AppHeader'
import { EmptyState } from '../../components/EmptyState'
import { inputClass } from '../../components/Pickers'
import { Sheet } from '../../components/Sheet'
import { useCategories, useCategoryMap, useWalletMap, useWallets } from '../../db/hooks'
import { db } from '../../db/schema'
import { setPeriodStart } from '../../db/payday'
import { useSettings } from '../../db/settings'
import { compareNewestFirst } from '../../db/transactions'
import type { TransactionType } from '../../db/types'
import { eachDay, formatDayLong, formatDayShort, todayKey } from '../../lib/dates'
import { advancedFilterCount, filterFromParams, filterToParams, filterTransactions, groupByDay, type TxFilter } from '../../lib/filter'
import { formatNumber, formatRupiah, formatSignedRupiah, parseAmountInput } from '../../lib/money'
import { monthPeriodLabel, monthPeriodName, overrideRange, periodConfig, scheduledStart, shiftMonthKey, type Period, type PeriodRule } from '../../lib/period'
import { summarizeRange, type RangeSummary } from '../../lib/periodSummary'
import { computeBalances, totalBalance } from '../../lib/balance'
import { summaryText, type SummaryText } from './summaryText'
import { showToast } from '../../components/toast'
import { ALL_TIME, balanceRange, PERIOD_PARAM, resolveScope, scopeRange, type HistoryScope } from './historyScope'
import { TransactionRow } from './TransactionRow'
import { useTransactionSheet } from './useTransactionSheet'

const PAGE_SIZE = 50

const TYPE_CHIPS: { value?: TransactionType; label: string }[] = [
  { label: 'Semua' },
  { value: 'expense', label: 'Pengeluaran' },
  { value: 'income', label: 'Pemasukan' },
  { value: 'transfer', label: 'Transfer' },
  { value: 'refund', label: 'Refund' },
]

export function HistoryPage() {
  const [params, setParams] = useSearchParams()
  const filter = useMemo(() => filterFromParams(params), [params])
  const categories = useCategoryMap()
  const wallets = useWalletMap()
  const sheet = useTransactionSheet()
  const [filterOpen, setFilterOpen] = useState(false)
  const [visible, setVisible] = useState(PAGE_SIZE)
  const [search, setSearch] = useState(filter.q ?? '')

  const settings = useSettings()
  const allWallets = useLiveQuery(() => db.wallets.toArray())
  const [startSheetOpen, setStartSheetOpen] = useState(false)
  const today = todayKey()
  const rule = useMemo<PeriodRule>(() => (settings ? periodConfig(settings) : 1), [settings])

  // Riwayat follows the payday period by default; a filter date range or "Semua waktu" overrides it.
  const periodParam = params.get(PERIOD_PARAM)
  const scope = useMemo(() => resolveScope(periodParam, filter, rule, today), [periodParam, filter, rule, today])
  const range = useMemo(() => scopeRange(scope), [scope])
  const { from: rangeFrom, to: rangeTo } = range

  const all = useLiveQuery(() => db.transactions.toArray())
  const results = useMemo(() => {
    if (!all) return undefined
    return filterTransactions(all, { ...filter, ...range }, (id) => categories.get(id)?.name).sort(compareNewestFirst)
  }, [all, filter, categories, range])

  const balances = useMemo(() => balanceRange(scope, filter), [scope, filter])
  const summary = useMemo(
    () => (balances && all && allWallets ? summarizeRange(allWallets, all, balances, filter.walletId) : null),
    [all, allWallets, balances, filter.walletId],
  )
  const text = useMemo(() => {
    if (!summary || !all || !allWallets) return null
    return summaryText({
      scope,
      rule,
      opening: summary.opening,
      closing: summary.closing,
      walletFiltered: !!filter.walletId,
      homeTotal: totalBalance(allWallets, computeBalances(allWallets, all)),
    })
  }, [summary, all, allWallets, filter.walletId, scope, rule])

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

  // Infinite scroll: load the next 50 when the sentinel comes into view (FR-4.2).
  const sentinel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = sentinel.current
    if (!el) return
    const observer = new IntersectionObserver((entries) => entries[0].isIntersecting && setVisible((v) => v + PAGE_SIZE), { rootMargin: '400px' })
    observer.observe(el)
    return () => observer.disconnect()
  }, [results])

  const groups = useMemo(() => groupByDay(results?.slice(0, visible) ?? []), [results, visible])
  const totals = useMemo(() => {
    let expense = 0
    let income = 0
    for (const tx of results ?? []) {
      if (tx.type === 'expense') expense += tx.amount
      else if (tx.type === 'refund') expense -= tx.amount
      else if (tx.type === 'income') income += tx.amount
    }
    return { expense: Math.max(0, expense), income }
  }, [results])

  const advanced = advancedFilterCount(filter)
  const exportParams = new URLSearchParams()
  if (rangeFrom) exportParams.set('from', rangeFrom)
  if (rangeTo) exportParams.set('to', rangeTo)

  return (
    <>
      <AppHeader
        title="Riwayat"
        eyebrow={results ? `${results.length} catatan` : undefined}
        actions={
          <Link to={`/lainnya/backup?${exportParams}`} aria-label="Export CSV" className="grid size-11 shrink-0 place-items-center rounded-full border border-border bg-surface active:bg-surface-muted">
            <Download className="size-5" strokeWidth={1.75} aria-hidden="true" />
          </Link>
        }
      />
      <main className="space-y-3 p-4">
        <div className="flex gap-2">
          <label className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-xl border border-border bg-surface px-4 focus-within:border-text">
            <Search className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
            <span className="sr-only">Cari transaksi</span>
            <input
              type="search"
              value={search}
              onChange={(e) => onSearch(e.target.value)}
              placeholder="Cari catatan atau kategori…"
              className="min-w-0 flex-1 bg-transparent py-3 text-sm outline-none"
            />
          </label>
          <button
            type="button"
            onClick={() => setFilterOpen(true)}
            aria-label={advanced ? `Filter, ${advanced} aktif` : 'Filter'}
            className={`flex min-h-12 shrink-0 items-center gap-2 rounded-xl border px-4 text-sm font-semibold ${advanced ? 'border-primary bg-primary text-on-primary' : 'border-border bg-surface'}`}
          >
            <SlidersHorizontal className="size-4" aria-hidden="true" />
            Filter
            {advanced > 0 && <span aria-hidden="true">· {advanced}</span>}
          </button>
        </div>

        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
          {TYPE_CHIPS.map((chip) => {
            const active = filter.type === chip.value
            return (
              <button
                key={chip.label}
                type="button"
                aria-pressed={active}
                onClick={() => applyFilter({ ...filter, type: chip.value })}
                className={`min-h-11 shrink-0 rounded-full border px-4 text-[13px] ${
                  active ? 'border-primary bg-primary font-semibold text-on-primary' : 'border-border bg-surface font-medium text-text-muted'
                }`}
              >
                {chip.label}
              </button>
            )
          })}
        </div>

        {scope.kind !== 'custom' && <PeriodNav scope={scope} onChange={setPeriod} onEditStart={() => setStartSheetOpen(true)} />}

        <SummaryCard
          totals={summary ?? totals}
          summary={summary}
          text={text}
          hideBalance={!!settings?.hideBalance}
        />

        {advanced > 0 && (
          <div className="flex flex-wrap gap-2 text-sm">
            {filter.from || filter.to ? (
              <ActiveChip
                label={`${filter.from ? formatDayShort(filter.from) : '…'} – ${filter.to ? formatDayShort(filter.to) : '…'}`}
                onClear={() => applyFilter({ ...filter, from: undefined, to: undefined })}
              />
            ) : null}
            {filter.categoryId && (
              <ActiveChip label={categories.get(filter.categoryId)?.name ?? 'Kategori'} onClear={() => applyFilter({ ...filter, categoryId: undefined })} />
            )}
            {filter.walletId && <ActiveChip label={wallets.get(filter.walletId)?.name ?? 'Dompet'} onClear={() => applyFilter({ ...filter, walletId: undefined })} />}
            {(filter.min !== undefined || filter.max !== undefined) && (
              <ActiveChip
                label={`Rp ${filter.min !== undefined ? formatNumber(filter.min) : '0'} – ${filter.max !== undefined ? formatNumber(filter.max) : '∞'}`}
                onClear={() => applyFilter({ ...filter, min: undefined, max: undefined })}
              />
            )}
          </div>
        )}

        {results && results.length === 0 ? (
          <>
          <EmptyState
            icon={ReceiptText}
            message={
              !all?.length
                ? 'Belum ada transaksi. Ketuk + untuk mencatat yang pertama.'
                : scope.kind === 'period'
                  ? `Tidak ada transaksi di ${monthPeriodLabel(scope.period)}${filter.q || advanced || filter.type ? ' yang cocok dengan filter' : ''}.`
                  : 'Tidak ada transaksi yang cocok dengan filter.'
            }
          />
          {all?.length && scope.kind === 'period' ? (
            <button type="button" onClick={() => setPeriod(ALL_TIME)} className="mx-auto flex min-h-11 items-center rounded-full border border-border bg-surface px-4 text-sm font-semibold">
              Cari di semua waktu
            </button>
          ) : null}
          </>
        ) : (
          groups.map((group) => (
            <section key={group.date}>
              <h2 className="flex items-baseline justify-between gap-3 pt-2 pb-2">
                <span className="label-caps">
                  {group.date === today ? 'Hari ini · ' : ''}
                  {formatDayLong(group.date)}
                </span>
                <span className="flex gap-2 text-[13px] font-semibold">
                  {group.expense > 0 && <span className="text-expense">-{formatRupiah(group.expense)}</span>}
                  {group.income > 0 && <span className="text-income">+{formatRupiah(group.income)}</span>}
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
      {scope.kind === 'period' && (
        <PeriodStartSheet open={startSheetOpen} period={scope.period} rule={rule} onClose={() => setStartSheetOpen(false)} />
      )}
    </>
  )
}

/** ‹ Desember 2026 › with the period's dates; next is disabled at the current period. */
function PeriodNav({ scope, onChange, onEditStart }: { scope: Exclude<HistoryScope, { kind: 'custom' }>; onChange: (value: string | null) => void; onEditStart: () => void }) {
  const arrow = 'grid size-11 shrink-0 place-items-center rounded-full border border-border bg-surface disabled:opacity-40'
  const link = 'min-h-11 text-[13px] font-semibold text-accent'
  if (scope.kind === 'all') {
    return (
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold">Semua waktu</p>
        <button type="button" onClick={() => onChange(null)} className={link}>
          Kembali ke periode ini
        </button>
      </div>
    )
  }
  const { period } = scope
  return (
    <div>
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => onChange(shiftMonthKey(period.key, -1))} aria-label="Periode sebelumnya" className={arrow}>
          <ChevronLeft className="size-5" aria-hidden="true" />
        </button>
        <div className="min-w-0 flex-1 text-center">
          <p className="font-semibold">{monthPeriodName(period)}</p>
          <p className="text-xs text-text-muted">
            {formatDayShort(period.start)} – {formatDayShort(period.end)}
          </p>
        </div>
        <button type="button" onClick={() => onChange(shiftMonthKey(period.key, 1))} disabled={scope.isCurrent} aria-label="Periode berikutnya" className={arrow}>
          <ChevronRight className="size-5" aria-hidden="true" />
        </button>
      </div>
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => onChange(ALL_TIME)} className={link}>
          Semua waktu
        </button>
        <button type="button" onClick={onEditStart} className={link}>
          Gaji masuk tanggal lain?
        </button>
      </div>
    </div>
  )
}

/**
 * Reads top to bottom as the sum it is: sisa bulan lalu + pemasukan − pengeluaran
 * (± lainnya) = saldo akhir. Pemasukan comes first, in the same order as Statistik.
 */
function SummaryCard({
  totals,
  summary,
  text,
  hideBalance,
}: {
  totals: { income: number; expense: number }
  summary: RangeSummary | null
  text: SummaryText | null
  hideBalance: boolean
}) {
  const money = (n: number) => (hideBalance ? 'Rp ••••••' : formatRupiah(n))
  const tone = (n: number) => (n < 0 && !hideBalance ? 'text-expense' : '')
  return (
    <section aria-label="Ringkasan" className="card divide-y divide-border">
      {summary && text && (
        <BalanceRow label={text.openingLabel} hint={text.openingHint} value={money(summary.opening)} valueClass={tone(summary.opening)} />
      )}
      <div className="grid grid-cols-2 divide-x divide-border py-3">
        <div className="px-4">
          <p className="label-caps">Pemasukan</p>
          <p className="truncate font-semibold text-income">+{formatRupiah(totals.income)}</p>
        </div>
        <div className="px-4">
          <p className="label-caps">Pengeluaran</p>
          <p className="truncate font-semibold text-expense">-{formatRupiah(totals.expense)}</p>
        </div>
      </div>
      {summary && summary.other !== 0 && (
        <BalanceRow label="Penyesuaian & lainnya" hint="Sesuaikan Saldo, dompet baru, atau transfer ke dompet di luar total" value={hideBalance ? 'Rp ••••••' : formatSignedRupiah(summary.other)} />
      )}
      {summary && text && <BalanceRow label={text.closingLabel} hint={text.closingHint} value={money(summary.closing)} valueClass={tone(summary.closing)} strong />}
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
function PeriodStartSheet({ open, period, rule, onClose }: { open: boolean; period: Period; rule: PeriodRule; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Gaji masuk tanggal lain?" subtitle={monthPeriodName(period)}>
      {open && <PeriodStartForm period={period} rule={rule} onClose={onClose} />}
    </Sheet>
  )
}

function PeriodStartForm({ period, rule, onClose }: { period: Period; rule: PeriodRule; onClose: () => void }) {
  const scheduled = scheduledStart(period.key, rule)
  const { min, max } = overrideRange(period.key, rule)
  const [start, setStart] = useState(period.start)
  const [saving, setSaving] = useState(false)

  const save = async (value: string | undefined) => {
    setSaving(true)
    try {
      await setPeriodStart(period.key, value)
      showToast(`${monthPeriodName(period)} mulai ${formatDayShort(value ?? scheduled)}`)
      onClose()
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Gagal menyimpan')
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-text-muted">
        Misal gaji masuk lebih awal karena tanggal merah, atau telat. Pilih tanggal gaji benar-benar masuk. Hanya periode ini yang berubah; periode sebelumnya otomatis berakhir sehari sebelumnya.
      </p>
      <label className="label-caps block">
        Periode mulai
        <select value={start} onChange={(e) => setStart(e.target.value)} className={`${inputClass} text-base font-normal tracking-normal text-text normal-case`}>
          {eachDay(min, max).map((d) => (
            <option key={d} value={d}>
              {formatDayLong(d)}
              {d === scheduled ? ' (jadwal)' : ''}
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={saving || period.start === scheduled}
          onClick={() => void save(undefined)}
          className="min-h-12 rounded-full border border-border font-semibold active:bg-surface-muted disabled:opacity-50"
        >
          Ikuti jadwal
        </button>
        <button type="button" disabled={saving || start === period.start} onClick={() => void save(start)} className="min-h-12 rounded-full bg-primary font-semibold text-on-primary disabled:opacity-60">
          Simpan
        </button>
      </div>
    </div>
  )
}

function ActiveChip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <span className="flex min-h-9 items-center gap-1 rounded-full border border-border bg-surface-muted pr-1 pl-3 text-[13px]">
      {label}
      <button type="button" onClick={onClear} aria-label={`Hapus filter ${label}`} className="grid size-8 place-items-center rounded-full">
        <X className="size-4" aria-hidden="true" />
      </button>
    </span>
  )
}

function FilterSheet({ open, filter, onClose, onApply }: { open: boolean; filter: TxFilter; onClose: () => void; onApply: (f: TxFilter) => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Filter">
      {open && <FilterForm filter={filter} onClose={onClose} onApply={onApply} />}
    </Sheet>
  )
}

function FilterForm({ filter, onClose, onApply }: { filter: TxFilter; onClose: () => void; onApply: (f: TxFilter) => void }) {
  const categories = useCategories() ?? []
  const wallets = useWallets() ?? []
  const [draft, setDraft] = useState(filter)
  // The labels are small caps; the controls inside them go back to body text.
  const field = `${inputClass} text-base font-normal tracking-normal text-text normal-case`

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        <label className="label-caps">
          Dari tanggal
          <input type="date" value={draft.from ?? ''} onChange={(e) => setDraft({ ...draft, from: e.target.value || undefined })} className={field} />
        </label>
        <label className="label-caps">
          Sampai tanggal
          <input type="date" value={draft.to ?? ''} onChange={(e) => setDraft({ ...draft, to: e.target.value || undefined })} className={field} />
        </label>
      </div>
      <label className="label-caps block">
        Kategori
        <select value={draft.categoryId ?? ''} onChange={(e) => setDraft({ ...draft, categoryId: e.target.value || undefined })} className={field}>
          <option value="">Semua kategori</option>
          <optgroup label="Pengeluaran">
            {categories.filter((c) => c.kind === 'expense').map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.archived ? ' (arsip)' : ''}
              </option>
            ))}
          </optgroup>
          <optgroup label="Pemasukan">
            {categories.filter((c) => c.kind === 'income').map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.archived ? ' (arsip)' : ''}
              </option>
            ))}
          </optgroup>
        </select>
      </label>
      <label className="label-caps block">
        Dompet
        <select value={draft.walletId ?? ''} onChange={(e) => setDraft({ ...draft, walletId: e.target.value || undefined })} className={field}>
          <option value="">Semua dompet</option>
          {wallets.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
              {w.archived ? ' (arsip)' : ''}
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="label-caps">
          Nominal min.
          <input
            inputMode="numeric"
            value={draft.min !== undefined ? formatNumber(draft.min) : ''}
            onChange={(e) => setDraft({ ...draft, min: e.target.value ? parseAmountInput(e.target.value) : undefined })}
            placeholder="0"
            className={field}
          />
        </label>
        <label className="label-caps">
          Nominal maks.
          <input
            inputMode="numeric"
            value={draft.max !== undefined ? formatNumber(draft.max) : ''}
            onChange={(e) => setDraft({ ...draft, max: e.target.value ? parseAmountInput(e.target.value) : undefined })}
            placeholder="Tanpa batas"
            className={field}
          />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => {
            onApply({ q: filter.q, type: filter.type })
            onClose()
          }}
          className="min-h-12 rounded-full border border-border font-semibold active:bg-surface-muted"
        >
          Reset
        </button>
        <button
          type="button"
          onClick={() => {
            onApply(draft)
            onClose()
          }}
          className="min-h-12 rounded-full bg-primary font-semibold text-on-primary"
        >
          Terapkan
        </button>
      </div>
    </div>
  )
}
