import { useLiveQuery } from 'dexie-react-hooks'
import { Check, Pencil, Plus, SkipForward, TriangleAlert, Zap } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { AppHeader } from '../../components/AppHeader'
import { AsyncButton } from '../../components/AsyncButton'
import { PageLoading } from '../../components/PageLoading'
import { SaveBar } from '../../components/SaveBar'
import { IconBadge } from '../../components/IconBadge'
import { AmountInput } from '../../components/Pickers'
import { SelectField } from '../../components/SelectField'
import { showToast } from '../../components/toast'
import { WarningNote } from '../../components/WarningNote'
import { useBalances, useCategoryMap } from '../../db/hooks'
import { confirmOccurrence, recordMissed, setRecurringPaused, skipOccurrence } from '../../db/recurring'
import { db } from '../../db/schema'
import type { DateKey, Recurring, RecurringOccurrence, RecurringTemplate, Wallet } from '../../db/types'
import { FROM_PARENT } from '../../hooks/useBack'
import { useMoney } from '../../hooks/useMoney'
import { useToday } from '../../hooks/useToday'
import { debtChanges } from '../../lib/balance'
import { diffDays, formatDayShort, formatDayShortYear } from '../../lib/dates'
import { goesPastDebt, isPerson, pastDebtText } from '../../lib/people'
import { describeSchedule, isActiveSchedule, isPaidByHand, monthlyEquivalent, nextOccurrence, occurrencesBetween, tooManyMissed, waitsUntil } from '../../lib/recurring'
import { ValidationError } from '../../lib/validation'
import { schedulePushUpdate } from '../../pwa/push'
import { walletOptions } from '../people/walletOptions'
import { refreshReminders } from '../reminders/refresh'
import { offeredWallets } from '../transactions/walletDefaults'
import { useT } from '../../i18n/useT'
import { bringBackBill } from './paidByHand'
import { TooManyMissedNote } from './TooManyMissedNote'

/** How many waiting items are shown at a time: after a long absence there can be thousands. */
const PENDING_SHOWN = 50
/** And how many dates that were marked as paid: in real use a few, but a crafted backup can have any number. */
const PAID_SHOWN = 50

type Filter = 'all' | 'expense' | 'income' | 'transfer'
type Side = 'walletId' | 'toWalletId'

const isUsable = (wallets: Wallet[], id?: string) => wallets.some((w) => w.id === id && !w.archived)

/** The sides of a schedule that point to an archived wallet, so it can't be recorded as it is. */
function archivedSides(template: RecurringTemplate, wallets: Wallet[]): Side[] {
  const sides: Side[] = template.type === 'transfer' ? ['walletId', 'toWalletId'] : ['walletId']
  return sides.filter((side) => !isUsable(wallets, template[side]))
}

export function RecurringPage() {
  const categories = useCategoryMap()
  const current = useBalances()
  const today = useToday()
  const [filter, setFilter] = useState<Filter>('all')
  // Pausing and resuming wait for "Simpan perubahan": schedule id → paused.
  const [pausedDraft, setPausedDraft] = useState<Record<string, boolean>>({})
  const t = useT()
  const m = t.recurring
  const money = useMoney()
  const data = useLiveQuery(async () => {
    const withStatus = (status: RecurringOccurrence['status']) => db.recurringOccurrences.where('status').equals(status).toArray()
    const [schedules, pending, skipped] = await Promise.all([db.recurring.toArray(), withStatus('pending'), withStatus('skipped')])
    const byDate = (a: RecurringOccurrence, b: RecurringOccurrence) => (a.date < b.date ? -1 : 1)
    return { schedules, pending: pending.sort(byDate), skipped: skipped.sort(byDate) }
  })

  if (!data || !current) {
    return (
      <>
        <AppHeader title={m.title} back />
        <PageLoading />
      </>
    )
  }
  const { wallets, balances } = current
  const byId = new Map(data.schedules.map((s) => [s.id, s]))
  // Only real differences count; toggling twice leaves nothing to save.
  const pauseChanges = data.schedules.filter((s) => s.id in pausedDraft && pausedDraft[s.id] !== !!s.paused)
  const active = data.schedules.filter((s) => !s.paused)
  const missed = tooManyMissed(data.schedules, today)
  const skipped = data.skipped.filter((o) => o.date >= today)
  const skippedBy = new Map(data.schedules.map((s) => [s.id, new Set<DateKey>()]))
  for (const o of skipped) skippedBy.get(o.recurringId)?.add(o.date)
  // "Sudah dibayar" on Beranda (FR-4.5). A date that the schedule doesn't have any more, because its day was changed, has nothing to bring back.
  const paid = skipped
    .filter((o) => {
      const s = byId.get(o.recurringId)
      return isPaidByHand(o) && s && occurrencesBetween(s, o.date, o.date).length > 0
    })
    .slice(0, PAID_SHOWN)
  const monthlyTotal = active.filter((s) => s.template.type === 'expense').reduce((sum, s) => sum + monthlyEquivalent(s, s.template.amount), 0)
  const list = data.schedules
    .filter((s) => filter === 'all' || s.template.type === filter)
    .map((s) => ({ s, paused: pausedDraft[s.id] ?? !!s.paused }))
    .map(({ s, paused }) => ({ s, paused, next: paused ? null : nextOccurrence(s, today, skippedBy.get(s.id)) }))
    .sort((a, b) => (a.next ?? '9999').localeCompare(b.next ?? '9999'))

  const afterChange = () => {
    void refreshReminders()
    schedulePushUpdate()
  }

  const savePauses = async () => {
    for (const s of pauseChanges) await setRecurringPaused(s.id, pausedDraft[s.id])
    setPausedDraft({})
    await recordMissed()
    afterChange()
    showToast(t.common.changesSaved)
  }

  /** What pausing a schedule and resuming it again comes to. It acts at once, because the button says all it does. */
  const goOnFromToday = async ({ id, name }: Recurring) => {
    await setRecurringPaused(id, false)
    await recordMissed()
    afterChange()
    showToast(m.goesOn(name))
  }

  /** "Batalkan" on a date that was marked as paid. At once as well: it only takes back what one tap did. */
  const bringBack = async ({ id, date }: RecurringOccurrence, { name }: Recurring) => {
    await bringBackBill(id)
    showToast(m.broughtBack(name, formatDayShort(date)))
  }

  return (
    <>
      <AppHeader
        title={m.title}
        back
        actions={
          <Link to="/lainnya/rutin/baru" state={FROM_PARENT} className="flex min-h-11 items-center gap-1 rounded-full bg-primary px-4 text-sm font-semibold text-on-primary">
            <Plus className="size-4" aria-hidden="true" /> {m.newButton}
          </Link>
        }
      />
      <main className="space-y-4 p-4">
        {missed && <TooManyMissedNote missed={missed} />}
        {data.pending.length > 0 && (
          <section className="space-y-2">
            <h2 className="label-caps">{m.needsConfirm(data.pending.length)}</h2>
            {data.pending.slice(0, PENDING_SHOWN).map((o) => {
              const s = byId.get(o.recurringId)
              return s ? (
                <PendingCard key={o.id} occurrence={o} schedule={s} categoryName={categories.get(s.template.categoryId ?? '')?.name} wallets={wallets} balances={balances} today={today} onDone={afterChange} />
              ) : null
            })}
            {data.pending.length > PENDING_SHOWN && <p className="py-2 text-center text-sm text-text-muted">{m.needsConfirmRest(data.pending.length - PENDING_SHOWN)}</p>}
          </section>
        )}

        <section className="rounded-xl border border-border bg-surface p-4">
          <p className="label-caps">{m.totalRecurring}</p>
          <p className="mt-1 text-2xl font-bold tracking-tight">
            {money.rupiah(monthlyTotal)} <span className="text-sm font-normal text-text-muted">{m.perMonth}</span>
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
              const waiting = paused ? null : waitsUntil(s, today)
              return (
                <li key={s.id} className="rounded-xl border border-border bg-surface p-4">
                  <div className="flex items-center gap-3">
                    <IconBadge icon={c?.icon ?? (s.template.type === 'transfer' ? 'wallet' : 'ellipsis')} color={c?.color ?? '#0d9488'} />
                    <Link to={`/lainnya/rutin/${s.id}`} state={FROM_PARENT} className="min-w-0 flex-1">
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
                      {money.rupiah(s.template.amount)}
                    </span>
                  </div>
                  {!paused &&
                    paid
                      .filter((o) => o.recurringId === s.id)
                      .map((o) => (
                        <div key={o.id} className="mt-2 -mb-2 flex items-center justify-between gap-3 border-t border-border pt-1 text-[13px]">
                          <span className="min-w-0 text-text-muted">{m.paidByHand(formatDayShort(o.date))}</span>
                          <AsyncButton
                            aria-label={`${m.bringBack}: ${s.name}, ${formatDayShort(o.date)}`}
                            onClick={() => bringBack(o, s)}
                            className="-mr-2 flex min-h-11 shrink-0 items-center px-2 font-semibold text-accent"
                          >
                            {m.bringBack}
                          </AsyncButton>
                        </div>
                      ))}
                  {isActiveSchedule(s) && archivedSides(s.template, wallets).length > 0 && (
                    <Link to={`/lainnya/rutin/${s.id}`} state={FROM_PARENT} className="mt-1 -mb-3 flex min-h-11 items-center gap-2 text-[13px] font-medium text-warning">
                      <TriangleAlert className="size-4 shrink-0" aria-hidden="true" /> {m.needsWallet}
                    </Link>
                  )}
                  {waiting && (
                    <div className="mt-3 border-t border-border pt-3 text-[13px]">
                      <p className="text-text-muted">{m.waitsUntil(formatDayShortYear(waiting))}</p>
                      <AsyncButton onClick={() => goOnFromToday(s)} className="mt-2 flex min-h-11 items-center rounded-full border border-border px-4 font-semibold active:bg-surface-muted">
                        {m.goOnFromToday}
                      </AsyncButton>
                    </div>
                  )}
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
  wallets,
  balances,
  today,
  onDone,
}: {
  occurrence: RecurringOccurrence
  schedule: Recurring
  categoryName?: string
  wallets: Wallet[]
  /** Of today. */
  balances: Map<string, number>
  today: DateKey
  onDone: () => void
}) {
  const { template } = schedule
  const [editing, setEditing] = useState(false)
  const [amount, setAmount] = useState(template.amount)
  // Replacements for an archived wallet, on either side of a transfer.
  const [picked, setPicked] = useState<Partial<Record<Side, string>>>({})
  const t = useT()
  const m = t.recurring
  const money = useMoney()
  const sides = archivedSides(template, wallets)
  // A pick only counts while its side is archived: another waiting item of this schedule may
  // have moved it to a different wallet, and then there is nothing left to replace.
  const choice = (side: Side) => (sides.includes(side) && isUsable(wallets, picked[side]) ? picked[side] : undefined)
  const nameOf = (id?: string) => wallets.find((w) => w.id === id)?.name
  const walletNames = [nameOf(template.walletId), template.type === 'transfer' && nameOf(template.toWalletId)].filter(Boolean).join(' → ')
  const archivedNote = (wallet?: Wallet) => (isPerson(wallet) && wallet ? t.people.archivedPickOther(wallet.name) : m.walletArchived(wallet?.name ?? '?'))

  // Why it waits, when it is more than what is still owed (FR-11.5): with the amount and the wallets as they are chosen here.
  const people = new Map(wallets.filter((w) => isPerson(w) && !w.archived).map((w) => [w.id, w]))
  const asChosen = { ...template, amount: editing ? amount : template.amount, walletId: choice('walletId') ?? template.walletId, toWalletId: choice('toWalletId') ?? template.toWalletId, date: occurrence.date }
  const pastDebt = template.type === 'transfer' ? debtChanges(people, balances, asChosen, today).filter(({ before, after }) => goesPastDebt(before, after)) : []

  const record = async () => {
    try {
      await confirmOccurrence(occurrence.id, { amount: editing ? amount : undefined, walletId: choice('walletId'), toWalletId: choice('toWalletId') })
    } catch (e) {
      if (!(e instanceof ValidationError)) throw e
      return showToast(e.message, { tone: 'danger' })
    }
    showToast(m.recorded(schedule.name))
    onDone()
  }

  return (
    <div className="card p-4">
      <p className="text-xs text-text-muted">
        {occurrence.date === today ? m.dueToday : m.dueOn(formatDayShort(occurrence.date))}
      </p>
      <p className="font-semibold">{schedule.name}</p>
      <p className="text-sm text-text-muted">{[categoryName, walletNames].filter(Boolean).join(' · ')}</p>
      {editing ? (
        <div className="mt-2">
          <AmountInput value={amount} onChange={setAmount} />
        </div>
      ) : (
        <p className="mt-2 text-2xl font-bold tabular-nums">{money.rupiah(template.amount)}</p>
      )}
      {sides.length > 0 && (
        <div className="mt-3 space-y-3">
          {sides.map((side) => {
            const other = side === 'walletId' ? 'toWalletId' : 'walletId'
            const otherWallet = template.type === 'transfer' ? (choice(other) ?? template[other]) : undefined
            return (
              <div key={side} className="space-y-2">
                <WarningNote>{archivedNote(wallets.find((w) => w.id === template[side]))}</WarningNote>
                <SelectField
                  label={template.type !== 'transfer' ? t.common.wallet : side === 'walletId' ? t.transaction.fromWallet : t.transaction.toWallet}
                  placeholder={t.transaction.chooseWallet}
                  value={choice(side)}
                  onChange={(id) => setPicked({ ...picked, [side]: id })}
                  options={walletOptions(
                    offeredWallets(wallets, template.type).filter((w) => w.id !== otherWallet),
                    template.type === 'expense' ? t.people.paidByGroup : t.people.group,
                  )}
                />
              </div>
            )
          })}
          <p className="text-xs text-text-muted">{m.walletForNext}</p>
        </div>
      )}
      {pastDebt.map(({ person, before, after }) => (
        <div key={person.id} className="mt-3">
          <WarningNote>{pastDebtText(person.name, before, after, money)}</WarningNote>
        </div>
      ))}
      {/* "Ubah nominal" gets more room than the other two, so it stays on one line on a 360 px phone. */}
      <div className="mt-3 grid grid-cols-[1fr_1.5fr_1fr] gap-2 border-t border-border pt-3 text-[13px] font-semibold">
        <AsyncButton
          icon={<Check className="size-4 shrink-0" aria-hidden="true" />}
          spinnerClassName="size-4"
          disabled={!sides.every(choice) || (editing && !(amount > 0))}
          onClick={record}
          className="flex min-h-11 items-center justify-center gap-1 rounded-full bg-primary text-on-primary disabled:opacity-50"
        >
          {m.record}
        </AsyncButton>
        <button type="button" onClick={() => setEditing(!editing)} className="flex min-h-11 items-center justify-center gap-1 rounded-full border border-border active:bg-surface-muted">
          <Pencil className="size-4 shrink-0" aria-hidden="true" /> {editing ? t.common.cancel : m.editAmount}
        </button>
        <AsyncButton
          icon={<SkipForward className="size-4 shrink-0" aria-hidden="true" />}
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
