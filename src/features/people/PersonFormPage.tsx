import { useLiveQuery } from 'dexie-react-hooks'
import { Eye } from 'lucide-react'
import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { AppHeader } from '../../components/AppHeader'
import { AsyncButton } from '../../components/AsyncButton'
import { ErrorNote } from '../../components/ErrorNote'
import { PageLoading } from '../../components/PageLoading'
import { AmountInput, DateInput, Field, inputClass } from '../../components/Pickers'
import { showToast } from '../../components/toast'
import { WarningNote } from '../../components/WarningNote'
import { db } from '../../db/schema'
import type { Transaction, Wallet } from '../../db/types'
import { saveWallet } from '../../db/wallets'
import { useBackTo, useLeave } from '../../hooks/useBack'
import { AmountsHidden, useMoney } from '../../hooks/useMoney'
import { useDefaulted, useStartedAt, useToday } from '../../hooks/useToday'
import { useT } from '../../i18n/useT'
import { toDateKey } from '../../lib/dates'
import { formatNumber, moneyFor } from '../../lib/money'
import { PICKER_COLORS } from '../../lib/palette'
import { archivedText, isPerson } from '../../lib/people'
import { beforeOf, beforeProblem, leftInArchive, namesake, openingDate, openingOf, type Before } from './personForm'

/** The same for everyone: what tells people apart is their name. The colours leave out the red side, because red is what the user owes. */
const ICON = 'hand-coins'
const COLORS = PICKER_COLORS.slice(5)

/** Adds someone, or changes them (FR-11.2). */
export function PersonFormPage() {
  const { id } = useParams()
  const data = useLiveQuery(async () => {
    const people = (await db.wallets.toArray()).filter(isPerson)
    if (!id) return { people, theirs: [] }
    const existing = people.find((p) => p.id === id)
    return existing ? { existing, people, theirs: await db.transactions.where('walletId').equals(id).or('toWalletId').equals(id).toArray() } : null
  }, [id])
  const t = useT()
  if (!data) {
    return (
      <>
        <AppHeader title={id ? t.people.editTitle : t.people.addTitle} back />
        {data === null ? <p className="p-8 text-center text-text-muted">{t.people.notFound}</p> : <PageLoading />}
      </>
    )
  }
  return <PersonForm key={id ?? 'new'} {...data} />
}

function PersonForm({ existing, people, theirs }: { existing?: Wallet; people: Wallet[]; theirs: Transaction[] }) {
  const navigate = useNavigate()
  const { state } = useLocation()
  const backToPerson = useBackTo(`/lainnya/utang/${existing?.id}`)
  const leave = useLeave()
  const t = useT()
  const m = t.people
  const money = useMoney()
  const today = useToday()
  // As they were when the form opened: once it is saved, the new one is among them.
  const [known] = useState(people)
  const [name, setName] = useState(existing?.name ?? '')
  const [before, setBefore] = useState<Before>(beforeOf(existing?.initialBalance ?? 0))
  const [amount, setAmount] = useState(Math.abs(existing?.initialBalance ?? 0))
  const startedAt = useStartedAt(!existing && !name && amount === 0)
  const [date, setDate] = useDefaulted(existing ? openingDate(theirs, today) : toDateKey(startedAt), existing?.initialBalance ? existing.initialDate : undefined)
  const [payLater, setPayLater] = useState(!!existing?.payLater)
  // With the eye closed the answers that are stored would say who owes whom (FR-4.4), so they wait for a tap.
  const [shown, setShown] = useState(!existing || !money.hidden)
  const [error, setError] = useState<string | null>(null)
  const same = namesake(known, name, existing?.id)
  const left = leftInArchive(existing, theirs, openingOf(before, amount), date, today)
  const typedName = name.trim()
  const answers: [Before, string][] = [
    ['none', m.beforeNone],
    ['owesMe', m.beforeOwesMe(typedName)],
    ['iOwe', m.beforeIOwe(typedName)],
  ]

  const save = async () => {
    try {
      // `saveWallet` says it when there is no name, and that comes first.
      const problem = typedName ? beforeProblem(before, amount) : null
      if (problem) return setError(problem)
      const id = await saveWallet(
        {
          name,
          type: 'person',
          color: existing?.color ?? COLORS[known.length % COLORS.length],
          icon: existing?.icon ?? ICON,
          initialBalance: openingOf(before, amount),
          initialDate: date,
          includeInTotal: false,
          payLater: payLater || undefined,
        },
        existing?.id,
      )
      showToast(existing ? t.common.changesSaved : m.added(typedName))
      if (existing) await backToPerson()
      // Their page takes the form's place, so what is below it stays the same.
      else await leave(() => navigate(`/lainnya/utang/${id}`, { replace: true, state }))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <>
      <AppHeader title={existing ? m.editTitle : m.addTitle} back />
      <main className="space-y-5 p-4">
        <div className="space-y-2">
          <Field label={t.common.name}>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder={m.namePlaceholder} maxLength={40} className={inputClass} />
          </Field>
          {same && <WarningNote>{m.sameName(same.name)}</WarningNote>}
        </div>

        {shown ? (
          <AmountsHidden value={false}>
            <fieldset className="space-y-2">
              <legend className="label-caps mb-2">{m.before}</legend>
              {answers.map(([value, label]) => (
                <label key={value} className={`flex min-h-12 items-center gap-3 rounded-xl border px-4 py-2 ${before === value ? 'border-primary bg-surface-muted' : 'border-border bg-surface'}`}>
                  <input type="radio" name="before" value={value} checked={before === value} onChange={() => setBefore(value)} className="size-5 shrink-0 accent-primary" />
                  <span className="min-w-0 font-medium wrap-anywhere">{label}</span>
                </label>
              ))}
            </fieldset>

            {before !== 'none' && (
              <>
                <Field label={m.beforeAmount}>
                  <AmountInput value={amount} onChange={setAmount} noMinus={t.validation.debtMinus(formatNumber(25_000))} />
                </Field>
                <Field label={m.beforeDate} hint={m.beforeDateHint}>
                  <DateInput value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} className={inputClass} />
                </Field>
              </>
            )}
            {existing && left !== 0 && <WarningNote>{archivedText(existing.name, left, moneyFor(false))}</WarningNote>}

            <label className="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-3">
              <span>
                <span className="block font-medium">{m.payLater}</span>
                <span className="block text-xs text-text-muted">{m.payLaterHint}</span>
              </span>
              <input type="checkbox" checked={payLater} onChange={(e) => setPayLater(e.target.checked)} className="size-5 shrink-0 accent-primary" />
            </label>
          </AmountsHidden>
        ) : (
          <button type="button" onClick={() => setShown(true)} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full glass font-semibold">
            <Eye className="size-5" aria-hidden="true" /> {t.common.showAmounts}
          </button>
        )}

        {error && <ErrorNote>{error}</ErrorNote>}
        <AsyncButton onClick={save} className="flex min-h-13 w-full items-center justify-center rounded-full bg-primary text-base font-semibold text-on-primary">
          {t.common.save}
        </AsyncButton>
      </main>
    </>
  )
}
