import { useLiveQuery } from 'dexie-react-hooks'
import { Check, Pencil, Plus, SkipForward, Zap } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { AppHeader } from '../../components/AppHeader'
import { AsyncButton } from '../../components/AsyncButton'
import { PageLoading } from '../../components/PageLoading'
import { SaveBar } from '../../components/SaveBar'
import { IconBadge } from '../../components/IconBadge'
import { AmountInput } from '../../components/Pickers'
import { showToast } from '../../components/toast'
import { useCategoryMap, useWalletMap } from '../../db/hooks'
import { confirmOccurrence, setRecurringPaused, skipOccurrence } from '../../db/recurring'
import { db } from '../../db/schema'
import type { Recurring, RecurringOccurrence } from '../../db/types'
import { diffDays, formatDayShort, todayKey } from '../../lib/dates'
import { formatRupiah } from '../../lib/money'
import { describeSchedule, monthlyEquivalent, nextOccurrence } from '../../lib/recurring'
import { schedulePushUpdate } from '../../pwa/push'
import { refreshReminders } from '../reminders/refresh'
import { useT } from '../../i18n/useT'

type Filter = 'all' | 'expense' | 'income' | 'transfer'

export function RecurringPage() {
  const categories = useCategoryMap()
  const wallets = useWalletMap()
  const [filter, setFilter] = useState<Filter>('all')
  // Pausing and resuming wait for "Simpan perubahan": schedule id → paused.
  const [pausedDraft, setPausedDraft] = useState<Record<string, boolean>>({})
  const t = useT()
  const m = t.recurring
  const data = useLiveQuery(async () => {
    const [schedules, pending] = await Promise.all([db.recurring.toArray(), db.recurringOccurrences.where('status').equals('pending').toArray()])
    return { schedules, pending: pending.sort((a, b) => (a.date < b.date ? -1 : 1)) }
  })
  const today = todayKey()

  if (!data) {
    return (
      <>
        <AppHeader title={m.title} back />
        <PageLoading />
      </>
    )
  }
  const byId = new Map(data.schedules.map((s) => [s.id, s]))
  // Only real differences count; toggling twice leaves nothing to save.
  const pauseChanges = data.schedules.filter((s) => s.id in pausedDraft && pausedDraft[s.id] !== !!s.paused)
  const active = data.schedules.filter((s) => !s.paused)
  const monthlyTotal = active.filter((s) => s.template.type === 'expense').reduce((sum, s) => sum + monthlyEquivalent(s, s.template.amount), 0)
  const list = data.schedules
    .filter((s) => filter === 'all' || s.template.type === filter)
    .map((s) => ({ s, paused: pausedDraft[s.id] ?? !!s.paused }))
    .map(({ s, paused }) => ({ s, paused, next: paused ? null : nextOccurrence(s, today) }))
    .sort((a, b) => (a.next ?? '9999').localeCompare(b.next ?? '9999'))

  const afterChange = () => {
    void refreshReminders()
    schedulePushUpdate()
  }

  const savePauses = async () => {
    for (const s of pauseChanges) await setRecurringPaused(s.id, pausedDraft[s.id])
    setPausedDraft({})
    afterChange()
    showToast(t.common.changesSaved)
  }

  return (
    <>
      <AppHeader
        title={m.title}
        back
        actions={
          <Link to="/lainnya/rutin/baru" className="flex min-h-11 items-center gap-1 rounded-full bg-primary px-4 text-sm font-semibold text-on-primary">
            <Plus className="size-4" aria-hidden="true" /> {m.newButton}
          </Link>
        }
      />
      <main className="space-y-4 p-4">
        {data.pending.length > 0 && (
          <section className="space-y-2">
            <h2 className="label-caps">{m.needsConfirm(data.pending.length)}</h2>
            {data.pending.map((o) => {
              const s = byId.get(o.recurringId)
              return s ? <PendingCard key={o.id} occurrence={o} schedule={s} categoryName={categories.get(s.template.categoryId ?? '')?.name} walletName={wallets.get(s.template.walletId)?.name} onDone={afterChange} /> : null
            })}
          </section>
        )}

        <section className="rounded-xl border border-border bg-surface p-4">
          <p className="label-caps">{m.totalRecurring}</p>
          <p className="mt-1 text-2xl font-bold tracking-tight">
            {formatRupiah(monthlyTotal)} <span className="text-sm font-normal text-text-muted">{m.perMonth}</span>
          </p>
          <p className="text-sm text-text-muted">
            {m.counts(active.length, active.filter((s) => s.mode === 'auto').length, active.filter((s) => s.mode === 'confirm').length)}
          </p>
        </section>

        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
          {(['all', 'expense', 'income', 'transfer'] as const).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={`min-h-11 shrink-0 rounded-full border px-4 text-[13px] ${filter === f ? 'border-primary bg-primary font-semibold text-on-primary' : 'border-border bg-surface font-medium text-text-muted'}`}
            >
              {m.chip(f === 'all' ? t.common.all : t.types[f], f === 'all' ? data.schedules.length : data.schedules.filter((s) => s.template.type === f).length)}
            </button>
          ))}
        </div>

        {list.length === 0 ? (
          <p className="rounded-xl border border-border bg-surface px-4 py-8 text-center text-sm text-text-muted">
            {m.empty}
          </p>
        ) : (
          <ul className="space-y-2">
            {list.map(({ s, paused, next }) => {
              const c = categories.get(s.template.categoryId ?? '')
              const days = next ? diffDays(today, next) : null
              return (
                <li key={s.id} className="rounded-xl border border-border bg-surface p-4">
                  <div className="flex items-center gap-3">
                    <IconBadge icon={c?.icon ?? (s.template.type === 'transfer' ? 'wallet' : 'ellipsis')} color={c?.color ?? '#0d9488'} />
                    <Link to={`/lainnya/rutin/${s.id}`} className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{s.name}</span>
                      <span className="block text-xs text-text-muted">{describeSchedule(s)}</span>
                    </Link>
                    <label className="flex min-h-11 items-center" aria-label={paused ? m.resume(s.name) : m.pause(s.name)}>
                      <input
                        type="checkbox"
                        checked={!paused}
                        onChange={(e) => setPausedDraft({ ...pausedDraft, [s.id]: !e.target.checked })}
                        className="size-5 accent-primary"
                      />
                    </label>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                    <span className="flex items-center gap-1 rounded-full border border-border bg-surface-muted px-2 py-0.5">
                      {s.mode === 'auto' ? <Zap className="size-3.5" aria-hidden="true" /> : <Check className="size-3.5" aria-hidden="true" />}
                      {s.mode === 'auto' ? m.auto : m.confirm}
                    </span>
                    <span className={`rounded-full px-2 py-0.5 ${days === 0 ? 'bg-expense-soft text-expense' : 'text-text-muted'}`}>
                      {paused ? m.paused : next ? (days === 0 ? t.dates.today : days === 1 ? t.dates.tomorrow : m.inDays(days ?? 0, formatDayShort(next))) : m.ended}
                    </span>
                    <span className={`ml-auto text-[15px] font-semibold ${s.template.type === 'income' ? 'text-income' : s.template.type === 'expense' ? 'text-expense' : ''}`}>
                      {s.template.type === 'income' ? '+' : s.template.type === 'expense' ? '-' : ''}
                      {formatRupiah(s.template.amount)}
                    </span>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </main>
      <SaveBar dirty={pauseChanges.length > 0} onSave={savePauses} onDiscard={() => setPausedDraft({})} />
    </>
  )
}

function PendingCard({
  occurrence,
  schedule,
  categoryName,
  walletName,
  onDone,
}: {
  occurrence: RecurringOccurrence
  schedule: Recurring
  categoryName?: string
  walletName?: string
  onDone: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [amount, setAmount] = useState(schedule.template.amount)
  const t = useT()
  const m = t.recurring

  const record = async (override?: number) => {
    await confirmOccurrence(occurrence.id, override)
    showToast(m.recorded(schedule.name))
    onDone()
  }

  return (
    <div className="card p-4">
      <p className="text-xs text-text-muted">
        {occurrence.date === todayKey() ? m.dueToday : m.dueOn(formatDayShort(occurrence.date))}
      </p>
      <p className="font-semibold">{schedule.name}</p>
      <p className="text-sm text-text-muted">{[categoryName, walletName].filter(Boolean).join(' · ')}</p>
      {editing ? (
        <div className="mt-2">
          <AmountInput value={amount} onChange={setAmount} />
        </div>
      ) : (
        <p className="mt-2 text-2xl font-bold tabular-nums">{formatRupiah(schedule.template.amount)}</p>
      )}
      <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border pt-3 text-[13px] font-semibold">
        <AsyncButton
          icon={<Check className="size-4" aria-hidden="true" />}
          spinnerClassName="size-4"
          disabled={editing && amount <= 0}
          onClick={() => record(editing ? amount : undefined)}
          className="flex min-h-11 items-center justify-center gap-1 rounded-full bg-primary text-on-primary disabled:opacity-50"
        >
          {m.record}
        </AsyncButton>
        <button type="button" onClick={() => setEditing(!editing)} className="flex min-h-11 items-center justify-center gap-1 rounded-full border border-border active:bg-surface-muted">
          <Pencil className="size-4" aria-hidden="true" /> {editing ? t.common.cancel : m.editAmount}
        </button>
        <AsyncButton
          icon={<SkipForward className="size-4" aria-hidden="true" />}
          spinnerClassName="size-4"
          onClick={() =>
            skipOccurrence(occurrence.id).then(() => {
              showToast(m.skipped)
              onDone()
            })
          }
          className="flex min-h-11 items-center justify-center gap-1 rounded-full border border-border active:bg-surface-muted"
        >
          {m.skip}
        </AsyncButton>
      </div>
    </div>
  )
}
