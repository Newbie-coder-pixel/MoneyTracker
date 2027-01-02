import { useLiveQuery } from 'dexie-react-hooks'
import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router'
import { AppHeader } from '../../components/AppHeader'
import { AsyncButton } from '../../components/AsyncButton'
import { PageLoading } from '../../components/PageLoading'
import { AmountInput, ConfirmButton, DateInput, Field, inputClass } from '../../components/Pickers'
import { SelectField } from '../../components/SelectField'
import { showToast } from '../../components/toast'
import { WarningNote } from '../../components/WarningNote'
import { useCategories, useWallets } from '../../db/hooks'
import { deleteRecurring, recordMissed, saveRecurring } from '../../db/recurring'
import { db } from '../../db/schema'
import type { Frequency, Recurring, RecurringTemplate } from '../../db/types'
import { useBackTo } from '../../hooks/useBack'
import { useDefaulted, useStartedAt, useToday } from '../../hooks/useToday'
import { isoWeekday, parseDateKey, toDateKey } from '../../lib/dates'
import { isPerson } from '../../lib/people'
import { describeSchedule } from '../../lib/recurring'
import { parseWhole, scheduleProblem, validateTransaction, ValidationError } from '../../lib/validation'
import { schedulePushUpdate } from '../../pwa/push'
import { walletOptions } from '../people/walletOptions'
import { refreshReminders } from '../reminders/refresh'
import { offeredWallets } from '../transactions/walletDefaults'
import { useT } from '../../i18n/useT'

export function RecurringFormPage() {
  const { id } = useParams()
  const existing = useLiveQuery(async () => (id ? ((await db.recurring.get(id)) ?? null) : null), [id])
  const t = useT()
  if (id && existing === undefined) {
    return (
      <>
        <AppHeader title={t.recurring.editTitle} back />
        <PageLoading />
      </>
    )
  }
  return <RecurringForm key={id ?? 'new'} existing={existing ?? undefined} />
}

const FREQUENCIES: Frequency[] = ['daily', 'weekly', 'monthly', 'yearly']

/** Keeps what is typed. Not a number field: those change it, each browser in its own way ("1,5" became 15 in one, 1.5 in another). */
function CountInput({ value, onChange, width }: { value: string; onChange: (typed: string) => void; width: string }) {
  return (
    <input
      type="text"
      inputMode="numeric"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`min-h-12 rounded-xl border border-border bg-surface px-3 text-center field-ring ${width}`}
    />
  )
}

function RecurringForm({ existing }: { existing?: Recurring }) {
  const backToList = useBackTo('/lainnya/rutin')
  const t = useT()
  const m = t.recurring
  const categories = useCategories() ?? []
  const wallets = useWallets() ?? []
  const ownWallets = wallets.filter((w) => !w.archived && !isPerson(w))
  const today = useToday()

  const [name, setName] = useState(existing?.name ?? '')
  const [type, setType] = useState<RecurringTemplate['type']>(existing?.template.type ?? 'expense')
  const [amount, setAmount] = useState(existing?.template.amount ?? 0)
  const startedAt = useStartedAt(!existing && !name && amount === 0)
  const start = existing?.startDate ?? toDateKey(startedAt)
  const [categoryId, setCategoryId] = useState(existing?.template.categoryId ?? '')
  const [walletId, setWalletId] = useState(existing?.template.walletId ?? '')
  const [toWalletId, setToWalletId] = useState(existing?.template.toWalletId ?? '')
  const [note, setNote] = useState(existing?.template.note ?? '')
  const [frequency, setFrequency] = useState<Frequency>(existing?.frequency ?? 'monthly')
  const [every, setEvery] = useState(String(existing?.interval ?? 1))
  const [dayOfWeek, setDayOfWeek] = useDefaulted(isoWeekday(start), existing?.dayOfWeek)
  const [dayOfMonth, setDayOfMonth] = useDefaulted(parseDateKey(start).day, existing?.dayOfMonth)
  const [monthOfYear, setMonthOfYear] = useDefaulted(parseDateKey(start).month, existing?.monthOfYear)
  const [startDate, setStartDate] = useDefaulted(start)
  const [endMode, setEndMode] = useState<'never' | 'date' | 'count'>(existing?.maxCount ? 'count' : existing?.endDate ? 'date' : 'never')
  const [endDate, setEndDate] = useState(existing?.endDate ?? '')
  const [times, setTimes] = useState(String(existing?.maxCount ?? 12))
  const [mode, setMode] = useState<Recurring['mode']>(existing?.mode ?? 'confirm')
  const [error, setError] = useState<string | null>(null)

  const kindCategories = categories.filter((c) => c.kind === (type === 'income' ? 'income' : 'expense') && (!c.archived || c.id === categoryId))
  // A person is never the default, also not for the other side of a transfer (FR-11.4).
  const effectiveWallet = walletId || ownWallets[0]?.id || ''
  const effectiveToWallet = type === 'transfer' ? toWalletId || ownWallets.find((w) => w.id !== effectiveWallet)?.id : undefined
  const chosen = wallets.filter((w) => w.id === effectiveWallet || w.id === effectiveToWallet)
  const withPerson = chosen.some(isPerson)
  const options = walletOptions(offeredWallets(wallets, type), type === 'expense' ? t.people.paidByGroup : t.people.group)
  // No silent default: a schedule filed under the wrong category skews every chart.
  const effectiveCategory = type === 'transfer' ? undefined : categoryId || undefined
  const [interval, maxCount] = [parseWhole(every), parseWhole(times)]
  const schedule = {
    frequency,
    interval,
    dayOfWeek: frequency === 'weekly' ? dayOfWeek : undefined,
    dayOfMonth: frequency === 'monthly' || frequency === 'yearly' ? dayOfMonth : undefined,
    monthOfYear: frequency === 'yearly' ? monthOfYear : undefined,
    startDate,
    // Still empty it can't be saved: that would be a schedule that never ends.
    endDate: endMode === 'date' ? endDate : undefined,
    maxCount: endMode === 'count' ? maxCount : undefined,
  }

  const save = async () => {
    const template: RecurringTemplate = {
      type,
      amount,
      categoryId: effectiveCategory,
      walletId: effectiveWallet,
      toWalletId: effectiveToWallet,
      note: note.trim(),
    }
    const problem = !name.trim() ? m.nameRequired : validateTransaction(template)
    if (problem) return setError(problem)
    try {
      await saveRecurring({ name: name.trim(), template, ...schedule, mode }, existing?.id)
    } catch (e) {
      if (!(e instanceof ValidationError)) throw e
      return setError(e.message)
    }
    const { created, pending } = await recordMissed()
    await refreshReminders()
    schedulePushUpdate()
    showToast(existing ? m.updated : created + pending ? m.savedProcessed(created + pending) : m.saved)
    await backToList()
  }

  return (
    <>
      <AppHeader title={existing ? m.editTitle : m.newTitle} back />
      <main className="space-y-5 p-4">
        <Field label={t.common.name}>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder={m.namePlaceholder} className={inputClass} />
        </Field>

        <div role="group" aria-label={m.kind} className="grid grid-cols-3 gap-1 rounded-full glass p-1">
          {(['expense', 'income', 'transfer'] as const).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={type === k}
              onClick={() => {
                setType(k)
                setCategoryId('')
                if (k === 'income' && isPerson(wallets.find((w) => w.id === walletId))) setWalletId('')
              }}
              className={`min-h-11 rounded-full text-sm font-semibold ${type === k ? 'glass-ink' : 'text-text-muted'}`}
            >
              {t.types[k]}
            </button>
          ))}
        </div>

        <Field label={t.transaction.amount}>
          <AmountInput value={amount} onChange={setAmount} />
        </Field>

        {type !== 'transfer' && (
          <SelectField
            label={t.common.category}
            placeholder={t.transaction.pickCategory}
            value={effectiveCategory}
            onChange={setCategoryId}
            options={kindCategories.map((c) => ({ value: c.id, label: c.name, color: c.color }))}
          />
        )}

        <div className={type === 'transfer' ? 'grid grid-cols-2 gap-3' : ''}>
          <SelectField
            label={type === 'transfer' ? t.transaction.fromWallet : withPerson ? t.people.group : t.common.wallet}
            placeholder={t.transaction.chooseWallet}
            value={effectiveWallet}
            onChange={setWalletId}
            options={options}
          />
          {type === 'transfer' && (
            <SelectField label={t.transaction.toWallet} placeholder={t.transaction.chooseWallet} value={effectiveToWallet} onChange={setToWalletId} options={options} />
          )}
        </div>
        {chosen
          .filter((w) => w.archived)
          .map((w) => (
            <WarningNote key={w.id}>{isPerson(w) ? t.people.archivedPickOther(w.name) : m.walletArchived(w.name)}</WarningNote>
          ))}

        <Field label={m.noteOptional}>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={140} className={inputClass} />
        </Field>

        <section className="space-y-4 rounded-xl border border-border bg-surface p-4">
          <div className="grid grid-cols-2 gap-3">
            <SelectField<Frequency> label={m.frequency} value={frequency} onChange={setFrequency} options={FREQUENCIES.map((f) => ({ value: f, label: m.frequencies[f].label }))} />
            <Field label={m.every}>
              <div className="mt-1 flex items-center gap-2">
                <CountInput value={every} onChange={setEvery} width="w-16" />
                <span className="text-text-muted">{m.frequencies[frequency].unit(interval)}</span>
              </div>
            </Field>
          </div>

          {frequency === 'weekly' && (
            <SelectField label={m.day} value={dayOfWeek} onChange={setDayOfWeek} options={m.weekdays.map((d, i) => ({ value: i + 1, label: d }))} />
          )}
          {(frequency === 'monthly' || frequency === 'yearly') && (
            <div className={frequency === 'yearly' ? 'grid grid-cols-2 gap-3' : ''}>
              {frequency === 'yearly' && (
                <SelectField label={m.month} value={monthOfYear} onChange={setMonthOfYear} options={m.months.map((month, i) => ({ value: i + 1, label: month }))} />
              )}
              <SelectField
                label={m.date}
                hint={dayOfMonth >= 29 ? m.shortMonthHint : undefined}
                value={dayOfMonth}
                onChange={setDayOfMonth}
                columns={7}
                options={Array.from({ length: 31 }, (_, i) => ({ value: i + 1, label: t.dates.dayOfMonth(i + 1), short: String(i + 1) }))}
              />
            </div>
          )}

          <Field label={m.start} hint={!existing && startDate < today ? m.backfillHint : undefined}>
            <DateInput value={startDate} onChange={(e) => e.target.value && setStartDate(e.target.value)} className={inputClass} />
          </Field>

          <SelectField<typeof endMode>
            label={m.ends}
            value={endMode}
            onChange={setEndMode}
            options={[
              { value: 'never', label: m.never },
              { value: 'date', label: m.onDate },
              { value: 'count', label: m.afterCount },
            ]}
          />
          {endMode === 'date' && <DateInput aria-label={m.endDate} value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} className={inputClass} />}
          {endMode === 'count' && (
            <label className="flex items-center gap-2 text-sm">
              <CountInput value={times} onChange={setTimes} width="w-20" />
              {m.times(maxCount)}
            </label>
          )}
          {!scheduleProblem(schedule) && <p className="text-sm font-medium text-accent">{describeSchedule(schedule)}</p>}
        </section>

        <fieldset className="space-y-2">
          <legend className="label-caps mb-2">{m.howToRecord}</legend>
          {(
            [
              ['confirm', m.modeConfirm, m.modeConfirmHint],
              ['auto', m.modeAuto, type === 'transfer' && withPerson ? t.people.autoHint : m.modeAutoHint],
            ] as const
          ).map(([value, label, hint]) => (
            <label key={value} className={`flex items-start gap-3 rounded-xl p-4 ${mode === value ? 'border border-primary bg-surface-muted' : 'border border-border bg-surface'}`}>
              <input type="radio" name="mode" value={value} checked={mode === value} onChange={() => setMode(value)} className="mt-1 size-5 accent-primary" />
              <span>
                <span className="block font-semibold">{label}</span>
                <span className="block text-xs text-text-muted">{hint}</span>
              </span>
            </label>
          ))}
        </fieldset>

        {existing && <p className="text-xs text-text-muted">{m.futureOnly}</p>}
        {error && (
          <p role="alert" className="rounded-xl border border-expense/30 bg-expense-soft px-4 py-3 text-sm text-expense">
            {error}
          </p>
        )}
        <AsyncButton onClick={save} className="flex min-h-13 w-full items-center justify-center rounded-full bg-primary text-base font-semibold text-on-primary">
          {m.save}
        </AsyncButton>
        {existing && (
          <ConfirmButton
            label={
              <>
                <Trash2 className="size-5" aria-hidden="true" /> {m.delete}
              </>
            }
            confirmLabel={t.common.tapAgainToDelete}
            onConfirm={async () => {
              await deleteRecurring(existing.id)
              await recordMissed()
              await refreshReminders()
              schedulePushUpdate()
              showToast(m.deleted)
              await backToList()
            }}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-expense/30 font-semibold text-expense"
          />
        )}
      </main>
    </>
  )
}
