import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { AppHeader } from '../../components/AppHeader'
import { AsyncButton } from '../../components/AsyncButton'
import { PageLoading } from '../../components/PageLoading'
import { IconBadge } from '../../components/IconBadge'
import { AmountInput, ColorPicker, DateInput, Field, IconPicker, inputClass } from '../../components/Pickers'
import { SelectField } from '../../components/SelectField'
import { showToast } from '../../components/toast'
import { WarningNote } from '../../components/WarningNote'
import { db } from '../../db/schema'
import { saveWallet } from '../../db/wallets'
import { useBackTo } from '../../hooks/useBack'
import { useDefaulted, useStartedAt, useToday } from '../../hooks/useToday'
import { toDateKey } from '../../lib/dates'
import { formatNumber } from '../../lib/money'
import { isOwnWallet, walletTypeInfo, WALLET_TYPES, type OwnWallet } from './walletTypes'
import { useT } from '../../i18n/useT'

export function WalletFormPage() {
  const { id } = useParams()
  const existing = useLiveQuery(async () => {
    const wallet = id ? await db.wallets.get(id) : undefined
    return isOwnWallet(wallet) ? wallet : null
  }, [id])
  const t = useT()
  if (id && !existing) {
    return (
      <>
        <AppHeader title={t.wallets.editTitle} back />
        {existing === null ? <p className="p-8 text-center text-text-muted">{t.wallets.notFound}</p> : <PageLoading />}
      </>
    )
  }
  return <WalletForm key={id ?? 'new'} existing={existing ?? undefined} />
}

function WalletForm({ existing }: { existing?: OwnWallet }) {
  const navigate = useNavigate()
  const { state } = useLocation()
  const backToWallet = useBackTo(`/lainnya/dompet/${existing?.id}`)
  const t = useT()
  const m = t.wallets
  const dayChoices = Array.from({ length: 28 }, (_, i) => ({ value: i + 1, label: t.dates.dayOfMonth(i + 1), short: String(i + 1) }))
  const [type, setType] = useState<OwnWallet['type']>(existing?.type ?? 'ewallet')
  const [name, setName] = useState(existing?.name ?? '')
  const [color, setColor] = useState(existing?.color ?? walletTypeInfo('ewallet').color)
  const [icon, setIcon] = useState(existing?.icon ?? walletTypeInfo('ewallet').icon)
  // Credit cards: the user types the debt as a positive number; it's stored negative.
  const [initial, setInitial] = useState(existing ? (existing.type === 'credit' ? -existing.initialBalance : existing.initialBalance) : 0)
  const startedAt = useStartedAt(!existing && !name && initial === 0)
  const [initialDate, setInitialDate] = useDefaulted(toDateKey(startedAt), existing?.initialDate)
  const today = useToday()
  const [includeInTotal, setIncludeInTotal] = useState(existing?.includeInTotal ?? true)
  const [creditLimit, setCreditLimit] = useState(existing?.creditLimit ?? 0)
  const [statementDay, setStatementDay] = useState(existing?.statementDay ?? 25)
  const [dueDay, setDueDay] = useState(existing?.dueDay ?? 15)
  const [error, setError] = useState<string | null>(null)
  const touchedLook = existing !== undefined

  const pickType = (next: OwnWallet['type']) => {
    setType(next)
    // Follow the type's default look until the user customises it.
    if (!touchedLook) {
      setColor(walletTypeInfo(next).color)
      setIcon(walletTypeInfo(next).icon)
    }
  }

  const save = async () => {
    try {
      const id = await saveWallet(
        {
          name,
          type,
          color,
          icon,
          initialBalance: type === 'credit' ? 0 - initial : initial,
          initialDate,
          includeInTotal,
          creditLimit: type === 'credit' ? creditLimit : undefined,
          statementDay: type === 'credit' ? statementDay : undefined,
          dueDay: type === 'credit' ? dueDay : undefined,
        },
        existing?.id,
      )
      showToast(existing ? m.updated : m.added)
      if (existing) await backToWallet()
      // A new wallet's page takes the form's place, so what is below it stays the same.
      else navigate(`/lainnya/dompet/${id}`, { replace: true, state })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <>
      <AppHeader title={existing ? m.editTitle : m.addTitle} back />
      <main className="space-y-5 p-4">
        <div className="flex items-center gap-3">
          <IconBadge icon={icon} color={color} size="lg" />
          <p className="text-lg font-semibold">{name || m.newWallet}</p>
        </div>

        <fieldset>
          <legend className="label-caps">{m.type}</legend>
          <div className="mt-1.5 grid grid-cols-4 gap-1 rounded-full glass p-1">
            {WALLET_TYPES.map((info) => (
              <button
                key={info.type}
                type="button"
                aria-pressed={type === info.type}
                disabled={!!existing && existing.type !== info.type && (existing.type === 'credit' || info.type === 'credit')}
                onClick={() => pickType(info.type)}
                className={`min-h-11 rounded-full text-xs font-semibold disabled:opacity-40 ${type === info.type ? 'glass-ink' : 'text-text-muted'}`}
              >
                {m.types[info.type]}
              </button>
            ))}
          </div>
        </fieldset>

        <Field label={t.common.name}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={m.namePlaceholder} maxLength={40} className={inputClass} />
        </Field>

        <Field label={type === 'credit' ? m.initialDebt : m.initialBalance} hint={type === 'credit' ? m.initialDebtHint : undefined}>
          <AmountInput value={initial} onChange={setInitial} signed={type !== 'credit'} noMinus={t.validation.debtMinus(formatNumber(25_000))} stored={!!existing} />
        </Field>

        <div className="space-y-2">
          <Field label={m.initialDate} hint={m.initialDateHint}>
            <DateInput value={initialDate} max={today} onChange={(e) => e.target.value && setInitialDate(e.target.value)} className={inputClass} />
          </Field>
          {/* Not every phone's date picker keeps to the limit, and an older version had none. */}
          {initialDate > today && <WarningNote>{m.futureOpeningForm}</WarningNote>}
        </div>

        {type === 'credit' && (
          <section className="space-y-4 rounded-xl border border-border bg-surface p-4">
            <Field label={m.limit}>
              <AmountInput value={creditLimit} onChange={setCreditLimit} stored={!!existing} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <SelectField label={m.statementDay} value={statementDay} onChange={setStatementDay} options={dayChoices} columns={7} />
              <SelectField label={m.dueDay} value={dueDay} onChange={setDueDay} options={dayChoices} columns={7} />
            </div>
          </section>
        )}

        <label className="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4">
          <span>
            <span className="block font-medium">{m.includeInTotal}</span>
            <span className="block text-xs text-text-muted">{m.includeHint}</span>
          </span>
          <input type="checkbox" checked={includeInTotal} onChange={(e) => setIncludeInTotal(e.target.checked)} className="size-5 accent-primary" />
        </label>

        <div>
          <p className="label-caps">{t.common.color}</p>
          <ColorPicker value={color} onChange={setColor} />
        </div>
        <div>
          <p className="label-caps">{t.common.icon}</p>
          <IconPicker value={icon} color={color} onChange={setIcon} />
        </div>

        {error && (
          <p role="alert" className="rounded-xl border border-expense/30 bg-expense-soft px-4 py-3 text-sm text-expense">
            {error}
          </p>
        )}
        <AsyncButton onClick={save} className="flex min-h-13 w-full items-center justify-center rounded-full bg-primary text-base font-semibold text-on-primary">
          {t.common.save}
        </AsyncButton>
      </main>
    </>
  )
}
