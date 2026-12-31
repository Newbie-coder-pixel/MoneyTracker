import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowRight, BellRing, ChevronLeft, NotebookText, Share, ShieldCheck, SquarePlus, WifiOff, Zap } from 'lucide-react'
import { createElement, useState, type ReactNode } from 'react'
import { AppLogo } from '../../components/AppLogo'
import { AsyncButton } from '../../components/AsyncButton'
import { ErrorNote } from '../../components/ErrorNote'
import { IconBadge } from '../../components/IconBadge'
import { AmountInput, inputClass } from '../../components/Pickers'
import { SelectField } from '../../components/SelectField'
import { TimeWheel } from '../../components/TimeWheel'
import { db } from '../../db/schema'
import { CASH_WALLET_ID } from '../../db/seed'
import { setSetting } from '../../db/settings'
import { saveWallet } from '../../db/wallets'
import { savePayday } from '../../db/payday'
import { useMoney } from '../../hooks/useMoney'
import { todayKey } from '../../lib/dates'
import { amountProblem } from '../../lib/validation'
import { isIOS, isStandalone } from '../../pwa/install-prompt'
import { enablePush } from '../../pwa/push'
import { EarlierVersions } from '../backup/EarlierVersions'
import { RestorePanel } from '../backup/RestorePanel'
import { choiceToSetting, type PaydayChoice } from '../settings/payday'
import { PaydayPicker } from '../settings/PaydayPicker'
import { BANK_NAMES, EWALLET_NAMES } from '../wallets/walletTypes'
import { LANGS } from '../../i18n/lang'
import { rich } from '../../i18n/rich'
import { useLang, useT } from '../../i18n/useT'
import { applyLanguage } from '../settings/applyLanguage'

type Step = 'install' | 'welcome' | 'restore' | 'payday' | 'wallets' | 'reminder'

const finish = () => setSetting('onboarded', true)
const STEPS = 4

type OptionalWalletValue = { on: boolean; name: string; custom: boolean; balance: number }
const OTHER = '__other__'
/** "Lainnya (tulis sendiri)" was chosen but no name typed yet. */
const missingName = (w: OptionalWalletValue) => w.on && w.custom && !w.name.trim()

/**
 * First-run flow (FR-10.4): welcome → payday → wallets & opening balances → reminder.
 * The payday step is an addition to the PRD: every month period follows it.
 */
export function Onboarding() {
  // iPhone in Safari: installed app and Safari don't share storage, so guide installation first (FR-10.5).
  const [step, setStep] = useState<Step>(isIOS() && !isStandalone() ? 'install' : 'welcome')
  const stepNumber = { install: 0, welcome: 1, restore: 1, payday: 2, wallets: 3, reminder: 4 }[step]
  const back: Partial<Record<Step, Step>> = { restore: 'welcome', payday: 'welcome', wallets: 'payday', reminder: 'wallets' }
  const t = useT()
  const m = t.onboarding

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      {/* Ledger-style progress: "Langkah 1 dari 3" over three rules, as in the mockup. */}
      <header className="pb-5">
        <div className="flex h-11 items-center gap-2">
          {back[step] && (
            <button type="button" onClick={() => setStep(back[step]!)} aria-label={t.common.back} className="-ml-3 grid size-11 place-items-center rounded-full">
              <ChevronLeft className="size-5" aria-hidden="true" />
            </button>
          )}
          <span className="label-caps flex-1">{stepNumber > 0 ? m.step(stepNumber, STEPS) : m.beforeStart}</span>
          {/* The language can be picked before anything else is read; later it's in Pengaturan. */}
          {step === 'install' || step === 'welcome' ? <LanguageSwitch /> : <span className="label-caps">Money Tracker</span>}
        </div>
        {stepNumber > 0 && (
          <div className="mt-1 flex gap-2" aria-hidden="true">
            {Array.from({ length: STEPS }, (_, i) => i + 1).map((n) => (
              <span key={n} className={`h-1 flex-1 rounded-full ${n <= stepNumber ? 'bg-primary' : 'bg-border'}`} />
            ))}
          </div>
        )}
      </header>

      {step === 'install' && <InstallStep onContinue={() => setStep('welcome')} />}
      {step === 'welcome' && <WelcomeStep onNext={() => setStep('payday')} onRestore={() => setStep('restore')} />}
      {step === 'restore' && (
        <div className="flex-1 space-y-4">
          <h1 className="text-[1.75rem] leading-9 font-bold tracking-tight">{m.restoreTitle}</h1>
          <p className="text-text-muted">{m.restoreHint}</p>
          <RestorePanel allowMerge={false} onRestored={() => void finish()} />
          <EarlierVersions hideEmpty onRestored={() => void finish()} />
        </div>
      )}
      {step === 'payday' && <PaydayStep onNext={() => setStep('wallets')} />}
      {step === 'wallets' && <WalletsStep onNext={() => setStep('reminder')} />}
      {step === 'reminder' && <ReminderStep />}

    </main>
  )
}

/** Compact ID / EN switch for the first screens, before Pengaturan is reachable. */
function LanguageSwitch() {
  const t = useT()
  const lang = useLang()
  return (
    <div role="radiogroup" aria-label={t.onboarding.language} className="flex gap-1 rounded-full glass p-1">
      {LANGS.map(({ code, nativeName, short }) => (
        <button
          key={code}
          type="button"
          role="radio"
          aria-checked={lang === code}
          aria-label={nativeName}
          lang={code}
          onClick={() => void applyLanguage(code)}
          className={`min-h-9 min-w-11 rounded-full px-2 text-xs font-bold ${lang === code ? 'glass-ink' : 'text-text-muted'}`}
        >
          {short}
        </button>
      ))}
    </div>
  )
}

/** The step's main button; an async `onClick` ignores repeat taps and spins while it saves. */
function Primary({ children, onClick, disabled }: { children: ReactNode; onClick: () => unknown; disabled?: boolean }) {
  return (
    <AsyncButton
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-13 w-full items-center justify-center gap-2 rounded-full bg-primary text-base font-semibold text-on-primary disabled:opacity-60"
    >
      {children}
    </AsyncButton>
  )
}

const INSTALL_ICONS = [Share, SquarePlus, AppLogo]

function InstallStep({ onContinue }: { onContinue: () => void }) {
  const m = useT().onboarding
  return (
    <div className="flex flex-1 flex-col gap-5">
      <h1 className="text-[1.75rem] leading-9 font-bold tracking-tight">{m.installTitle}</h1>
      <p className="text-text-muted">{m.installIntro}</p>
      <ol className="space-y-3">
        {m.installSteps.map(([title, hint], i) => (
          <li key={i} className="flex items-start gap-3 rounded-xl border border-border bg-surface p-4">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-border bg-surface-muted">
              {createElement(INSTALL_ICONS[i], { className: 'size-5' })}
            </span>
            <span>
              <span className="block font-semibold">
                {i + 1}. {title}
              </span>
              <span className="block text-sm text-text-muted">{hint}</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="mt-auto space-y-2">
        <button type="button" onClick={onContinue} className="min-h-12 w-full rounded-full glass font-semibold">
          {m.continueInSafari}
        </button>
        <p className="text-center text-xs text-text-muted">{m.safariNote}</p>
      </div>
    </div>
  )
}

function WelcomeStep({ onNext, onRestore }: { onNext: () => void; onRestore: () => void }) {
  const m = useT().onboarding
  const icons = [Zap, ShieldCheck, WifiOff]
  return (
    <div className="flex flex-1 flex-col gap-5">
      <div className="grid size-14 place-items-center rounded-xl border border-border bg-surface-muted">
        <NotebookText className="size-6" strokeWidth={1.75} aria-hidden="true" />
      </div>
      <div>
        <h1 className="text-[2rem] leading-[1.15] font-bold tracking-tight">
          {m.headline1}
          <br />
          {m.headline2}
        </h1>
        <p className="mt-3 text-text-muted">{m.intro}</p>
      </div>
      <ul className="card space-y-4 p-4">
        {m.points.map(([title, hint], i) => (
          <li key={title} className="flex items-start gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-border bg-surface-muted text-accent">
              {createElement(icons[i], { className: 'size-5' })}
            </span>
            <span>
              <span className="block text-[15px] font-semibold">{title}</span>
              <span className="block text-[13px] text-text-muted">{hint}</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-auto space-y-3">
        <Primary onClick={onNext}>
          {m.start} <ArrowRight className="size-5" aria-hidden="true" />
        </Primary>
        <p className="text-center text-sm text-text-muted">
          {m.haveBackup}{' '}
          <button type="button" onClick={onRestore} className="min-h-11 font-semibold text-accent underline underline-offset-2">
            {m.restoreLink}
          </button>
        </p>
      </div>
    </div>
  )
}

function PaydayStep({ onNext }: { onNext: () => void }) {
  const [choice, setChoice] = useState<PaydayChoice | null>(null)
  const m = useT().onboarding

  const save = async () => {
    if (!choice) return
    const { day, weekend } = choiceToSetting(choice)
    await savePayday(day, weekend)
    onNext()
  }

  return (
    <div className="flex flex-1 flex-col gap-4">
      <p className="label-caps">{m.paydayEyebrow}</p>
      <h1 className="text-[1.75rem] leading-9 font-bold tracking-tight">{m.paydayTitle}</h1>
      <p className="text-sm text-text-muted">{m.paydayHint}</p>
      <PaydayPicker value={choice} onChange={setChoice} />
      <div className="mt-auto">
        <Primary onClick={save} disabled={!choice}>
          {m.toWallets} <ArrowRight className="size-5" aria-hidden="true" />
        </Primary>
      </div>
    </div>
  )
}

function WalletsStep({ onNext }: { onNext: () => void }) {
  const cash = useLiveQuery(() => db.wallets.get(CASH_WALLET_ID))
  const [cashBalance, setCashBalance] = useState<number | null>(null)
  const [ewallet, setEwallet] = useState<OptionalWalletValue>({ on: true, name: 'GoPay', custom: false, balance: 0 })
  const [bank, setBank] = useState<OptionalWalletValue>({ on: true, name: 'BCA', custom: false, balance: 0 })
  const [showErrors, setShowErrors] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const t = useT()
  const m = t.onboarding
  const money = useMoney()
  const cashValue = cashBalance ?? cash?.initialBalance ?? 0
  const balances = [cashValue, ewallet.on ? ewallet.balance : 0, bank.on ? bank.balance : 0]
  // Without the ones that aren't an amount yet (NaN) or are refused for their minus.
  const total = balances.reduce((sum, balance) => sum + Math.max(0, balance || 0), 0)

  const save = async () => {
    // Nothing is stored before all of them are right.
    const wrongAmount = amountProblem(...balances) ?? (balances.some((balance) => balance < 0) ? t.validation.firstBalanceMinus : null)
    setProblem(wrongAmount)
    if (wrongAmount) return document.querySelector<HTMLInputElement>('input[aria-invalid="true"]')?.focus()
    if (missingName(ewallet) || missingName(bank)) {
      setShowErrors(true)
      requestAnimationFrame(() => document.querySelector<HTMLInputElement>('input[aria-invalid="true"]')?.focus())
      return
    }
    const today = todayKey()
    if (cash) await db.wallets.update(cash.id, { initialBalance: cashValue, initialDate: today })
    const base = { initialDate: today, includeInTotal: true }
    if (ewallet.on) await saveWallet({ ...base, name: ewallet.name.trim(), type: 'ewallet', color: '#0891b2', icon: 'smartphone', initialBalance: ewallet.balance })
    if (bank.on) await saveWallet({ ...base, name: bank.name.trim(), type: 'bank', color: '#2563eb', icon: 'landmark', initialBalance: bank.balance })
    onNext()
  }

  return (
    <div className="flex flex-1 flex-col gap-4">
      <p className="label-caps">{m.walletsEyebrow}</p>
      <h1 className="text-[1.75rem] leading-9 font-bold tracking-tight">{m.walletsTitle}</h1>
      <p className="text-sm text-text-muted">{m.walletsHint}</p>

      <section className="rounded-xl border border-border bg-surface p-4">
        <div className="flex items-center gap-3">
          <IconBadge icon="banknote" color="#059669" />
          <span className="font-semibold">{m.cash}</span>
        </div>
        <AmountInput value={cashValue} onChange={setCashBalance} noMinus={t.validation.firstBalanceMinus} />
      </section>
      <OptionalWallet id="ewallet" icon="smartphone" color="#0891b2" label={m.ewallet} names={EWALLET_NAMES} value={ewallet} showError={showErrors} onChange={setEwallet} />
      <OptionalWallet id="bank" icon="landmark" color="#2563eb" label={m.bank} names={BANK_NAMES} value={bank} showError={showErrors} onChange={setBank} />
      <p className="text-xs text-text-muted">{m.addLater}</p>

      <div className="mt-auto space-y-3">
        <div className="flex items-baseline justify-between border-t border-border pt-3">
          <span className="label-caps">{m.totalInitial}</span>
          <span className="text-xl font-bold tracking-tight">{money.rupiah(total)}</span>
        </div>
        {problem && <ErrorNote>{problem}</ErrorNote>}
        <Primary onClick={save}>
          {m.toReminder} <ArrowRight className="size-5" aria-hidden="true" />
        </Primary>
      </div>
    </div>
  )
}

function OptionalWallet({
  id,
  icon,
  color,
  label,
  names,
  value,
  onChange,
  showError,
}: {
  /** Stable DOM id prefix (the label changes with the language). */
  id: string
  icon: string
  color: string
  label: string
  names: string[]
  value: OptionalWalletValue
  onChange: (v: OptionalWalletValue) => void
  showError: boolean
}) {
  const invalid = showError && missingName(value)
  const errorId = `${id}-error`
  const t = useT()
  const m = t.onboarding
  return (
    <section className={`rounded-xl border border-border bg-surface p-4 ${value.on ? '' : 'opacity-70'}`}>
      <label className="flex items-center gap-3">
        <IconBadge icon={icon} color={color} />
        <span className="flex-1 font-semibold">{label}</span>
        <input type="checkbox" checked={value.on} onChange={(e) => onChange({ ...value, on: e.target.checked })} className="size-5 accent-primary" aria-label={m.addWallet(label)} />
      </label>
      {value.on && (
        <div className="mt-2 space-y-1">
          <SelectField
            ariaLabel={m.chooseWallet(label)}
            title={m.chooseWallet(label)}
            value={value.custom ? OTHER : value.name}
            onChange={(v) => onChange(v === OTHER ? { ...value, custom: true, name: '' } : { ...value, custom: false, name: v })}
            options={[...names.map((name) => ({ value: name, label: name })), { value: OTHER, label: m.otherWallet }]}
          />
          {value.custom && (
            <input
              value={value.name}
              onChange={(e) => onChange({ ...value, name: e.target.value })}
              aria-label={m.walletName(label)}
              placeholder={m.writeWalletName(label)}
              maxLength={40}
              required
              autoFocus
              aria-invalid={invalid}
              aria-describedby={invalid ? errorId : undefined}
              className={`${inputClass} ${invalid ? 'border-expense' : ''}`}
            />
          )}
          {invalid && (
            <p id={errorId} className="px-1 text-sm text-expense">
              {m.walletNameRequired(label)}
            </p>
          )}
          <AmountInput value={value.balance} onChange={(balance) => onChange({ ...value, balance })} noMinus={t.validation.firstBalanceMinus} />
        </div>
      )}
    </section>
  )
}

function ReminderStep() {
  const [time, setTime] = useState('21:00')
  const [message, setMessage] = useState<string | null>(null)
  const ios = isIOS() && !isStandalone()
  const m = useT().onboarding

  const activate = async () => {
    await setSetting('dailyReminderTime', time)
    const result = await enablePush()
    if (result.ok) return void finish()
    setMessage(
      result.reason === 'denied'
        ? m.pushDenied
        : result.reason === 'ios-install'
          ? m.pushIosInstall
          : m.pushFailed(result.detail ?? result.reason),
    )
  }

  return (
    <div className="flex flex-1 flex-col gap-4">
      <p className="label-caps">{m.reminderEyebrow}</p>
      <h1 className="text-[1.75rem] leading-9 font-bold tracking-tight">{m.reminderTitle}</h1>
      <p className="text-sm text-text-muted">{m.reminderHint}</p>
      <section className="rounded-xl border border-border bg-surface p-4">
        <p className="flex items-center gap-2 font-semibold">
          <BellRing className="size-5" aria-hidden="true" /> {m.dailyReminder}
        </p>
        <p className="mt-1 text-sm text-text-muted">{m.wheelHint}</p>
        <div className="mt-3">
          <TimeWheel value={time} onChange={setTime} />
        </div>
      </section>
      {ios && (
        <p className="rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm">
          {rich(m.iosWarning, { path: <b>{m.iosPath}</b> })}
        </p>
      )}
      {message && (
        <p role="alert" className="rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm">
          {message}
        </p>
      )}
      <div className="mt-auto space-y-2">
        {message ? (
          <Primary onClick={finish}>{m.done}</Primary>
        ) : (
          <Primary onClick={activate}>
            {m.activate}
          </Primary>
        )}
        {!message && (
          <AsyncButton
            onClick={() => setSetting('dailyReminderTime', time).then(finish)}
            className="flex min-h-12 w-full items-center justify-center rounded-full font-semibold text-text-muted"
          >
            {m.skip}
          </AsyncButton>
        )}
      </div>
    </div>
  )
}
