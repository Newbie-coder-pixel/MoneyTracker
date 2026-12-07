import { Bell, Check, ChevronRight, DatabaseBackup, FingerprintPattern, HardDrive, KeyRound, Languages, Monitor, Moon, Shapes, Sun, TriangleAlert, Wallet, type LucideIcon } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { AppHeader } from '../../components/AppHeader'
import { AsyncButton } from '../../components/AsyncButton'
import { PageLoading } from '../../components/PageLoading'
import { inputClass } from '../../components/Pickers'
import { SaveBar } from '../../components/SaveBar'
import { Sheet } from '../../components/Sheet'
import { Spinner } from '../../components/Spinner'
import { showToast } from '../../components/toast'
import { SKIP_UNSAVED_GUARD } from '../../components/unsavedGuard'
import { usePendingPath } from '../../components/usePendingPath'
import { deleteAllData } from '../../db/backup'
import { checkBudgets } from '../../db/budgets'
import { savePayday } from '../../db/payday'
import { setSetting, useSettings } from '../../db/settings'
import type { Settings } from '../../db/types'
import { useTheme } from '../../hooks/useTheme'
import { todayKey } from '../../lib/dates'
import { hashPin, newSalt, PIN_MIN, verifyPin } from '../../lib/pin'
import { storageStatus, type StorageFacts } from '../../lib/storage'
import type { ThemePreference } from '../../lib/theme'
import { syncPushOnOpen } from '../../pwa/push'
import { readStorageFacts, requestPersistentStorage } from '../../pwa/storage'
import { refreshReminders } from '../reminders/refresh'
import { isBiometricAvailable, registerBiometric } from '../security/biometric'
import { unlock } from '../security/lockState'
import { PinPad } from '../security/PinPad'
import { choiceFromSettings, choiceToSetting, samePayday, type PaydayChoice } from './payday'
import { PaydayPicker } from './PaydayPicker'
import { applyLanguage } from './applyLanguage'
import { t as messages } from '../../i18n'
import { LANGS, type Lang } from '../../i18n/lang'
import { rich } from '../../i18n/rich'
import { useLang, useT } from '../../i18n/useT'

const THEME_OPTIONS: { value: ThemePreference; icon: LucideIcon }[] = [
  { value: 'light', icon: Sun },
  { value: 'dark', icon: Moon },
  { value: 'system', icon: Monitor },
]

export function SettingsPage() {
  const { preference, setPreference } = useTheme()
  const settings = useSettings()
  const navigate = useNavigate()
  const [pinFlow, setPinFlow] = useState<'set' | 'change' | 'remove' | null>(null)
  const [confirmText, setConfirmText] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [biometricAvailable, setBiometricAvailable] = useState(false)
  const [storage, setStorage] = useState<StorageFacts | null>(null)
  // Edits wait here until "Simpan perubahan"; null = unchanged, show the stored value.
  const [paydayDraft, setPaydayDraft] = useState<PaydayChoice | null>(null)
  const [hideDraft, setHideDraft] = useState<boolean | null>(null)
  const [themeDraft, setThemeDraft] = useState<ThemePreference | null>(null)
  const [langDraft, setLangDraft] = useState<Lang | null>(null)
  const t = useT()
  const lang = useLang()
  const m = t.settings

  useEffect(() => {
    void isBiometricAvailable().then(setBiometricAvailable)
    void readStorageFacts().then(setStorage)
  }, [])

  if (!settings) {
    return (
      <>
        <AppHeader title={m.title} back />
        <PageLoading />
      </>
    )
  }

  const savedPayday = choiceFromSettings(settings)
  const payday = paydayDraft ?? savedPayday
  const paydayChanged = !!paydayDraft && !samePayday(paydayDraft, savedPayday)
  const hideBalance = hideDraft ?? settings.hideBalance
  const theme = themeDraft ?? preference
  const language = langDraft ?? lang
  const dirty = paydayChanged || hideBalance !== settings.hideBalance || theme !== preference || language !== lang

  const discard = () => {
    setPaydayDraft(null)
    setHideDraft(null)
    setThemeDraft(null)
    setLangDraft(null)
  }

  const saveChanges = async () => {
    if (paydayDraft && paydayChanged) {
      const { day, weekend } = choiceToSetting(paydayDraft)
      await savePayday(day, weekend)
    }
    if (hideBalance !== settings.hideBalance) await setSetting('hideBalance', hideBalance)
    if (theme !== preference) setPreference(theme)
    // Last: switching the language remounts every screen, this one included.
    if (language !== lang) await applyLanguage(language)
    discard()
    // Read at call time, so after a language switch the toast is in the new language.
    showToast(messages().common.changesSaved)
  }

  const deleteAll = async () => {
    await deleteAllData()
    await checkBudgets([todayKey()])
    await refreshReminders()
    void syncPushOnOpen()
    showToast(m.allDeleted)
    // Everything is gone, so unsaved edits here don't matter any more.
    navigate('/', { replace: true, state: SKIP_UNSAVED_GUARD })
  }

  const toggleBiometric = async (enable: boolean) => {
    if (!enable) {
      await setSetting('biometricCredentialId', undefined)
      return showToast(m.biometricOff)
    }
    const credentialId = await registerBiometric()
    if (!credentialId) return showToast(m.biometricNotEnabled)
    await setSetting('biometricCredentialId', credentialId)
    showToast(m.biometricOn)
  }

  const protectStorage = async () => {
    const granted = await requestPersistentStorage()
    setStorage(await readStorageFacts())
    showToast(granted ? m.storageProtected : m.storageDenied)
  }
  const storageInfo = storage && storageStatus(storage)

  // Biometrics sit on top of the PIN, so the switch is shown but locked until a PIN exists.
  const biometricOn = !!settings.pinHash && !!settings.biometricCredentialId
  const biometricUsable = !!settings.pinHash && (biometricAvailable || biometricOn)
  const biometricHint = !settings.pinHash
    ? m.biometricNeedsPin
    : biometricUsable
      ? m.biometricUsable
      : m.biometricUnavailable

  return (
    <>
      <AppHeader title={m.title} back />
      <main className="space-y-5 p-4">
        <Section title={m.financial}>
          <div className="space-y-3 px-4 py-4">
            <span className="block">
              <span className="block font-medium">{m.payday}</span>
              <span className="block text-xs text-text-muted">{m.paydayHint}</span>
            </span>
            <PaydayPicker value={payday} onChange={setPaydayDraft} />
          </div>
          <label className="flex min-h-16 items-center gap-3 px-4 py-3">
            <span className="flex-1">
              <span className="block font-medium">{m.hideBalance}</span>
              <span className="block text-xs text-text-muted">{m.hideBalanceHint}</span>
            </span>
            <input type="checkbox" checked={hideBalance} onChange={(e) => setHideDraft(e.target.checked)} className="size-5 accent-primary" />
          </label>
          <NavRow to="/lainnya/dompet" icon={Wallet} label={m.manageWallets} />
          <NavRow to="/lainnya/kategori" icon={Shapes} label={m.manageCategories} />
        </Section>

        <Section title={m.appearance}>
          <div className="p-4">
            <p id="theme-heading" className="mb-3 font-medium">
              {m.theme}
            </p>
            <div role="radiogroup" aria-labelledby="theme-heading" className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-surface-muted p-1">
              {THEME_OPTIONS.map(({ value, icon: Icon }) => {
                const selected = theme === value
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setThemeDraft(value)}
                    className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-lg border text-[13px] ${selected ? 'border-border bg-surface font-semibold text-text' : 'border-transparent font-medium text-text-muted'}`}
                  >
                    <Icon className="size-5" aria-hidden="true" />
                    {m.themes[value]}
                  </button>
                )
              })}
            </div>
          </div>
        </Section>

        {/* Each language is listed in its own name, so it can be found from any language. */}
        <Section title={m.language}>
          <div className="p-4">
            <p className="mb-3 flex items-center gap-2 text-xs text-text-muted">
              <Languages className="size-4 shrink-0" aria-hidden="true" />
              {m.languageHint}
            </p>
            <div role="radiogroup" aria-label={m.language} className="space-y-2">
              {LANGS.map(({ code, nativeName, short }) => {
                const selected = language === code
                return (
                  <button
                    key={code}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    lang={code}
                    onClick={() => setLangDraft(code)}
                    className={`flex min-h-12 w-full items-center gap-3 rounded-xl border px-4 text-left ${selected ? 'border-primary bg-surface-muted font-semibold' : 'border-border font-medium'}`}
                  >
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-surface text-xs font-bold text-text-muted" aria-hidden="true">
                      {short}
                    </span>
                    <span className="flex-1">{nativeName}</span>
                    {selected && <Check className="size-5 text-accent" aria-hidden="true" />}
                  </button>
                )
              })}
            </div>
          </div>
        </Section>

        <Section title={m.security}>
          {settings.pinHash ? (
            <>
              <button type="button" onClick={() => setPinFlow('change')} className="flex min-h-14 w-full items-center gap-3 px-4 text-left">
                <KeyRound className="size-5" aria-hidden="true" />
                <span className="flex-1 font-medium">{m.changePin}</span>
                <ChevronRight className="size-4 text-text-muted" aria-hidden="true" />
              </button>
              <button type="button" onClick={() => setPinFlow('remove')} className="flex min-h-14 w-full items-center gap-3 px-4 text-left">
                <KeyRound className="size-5 text-text-muted" aria-hidden="true" />
                <span className="flex-1 font-medium">{m.disablePin}</span>
                <ChevronRight className="size-4 text-text-muted" aria-hidden="true" />
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setPinFlow('set')} className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left">
              <KeyRound className="size-5" aria-hidden="true" />
              <span className="flex-1">
                <span className="block font-medium">{m.lockWithPin}</span>
                <span className="block text-xs text-text-muted">{m.lockWithPinHint}</span>
              </span>
              <ChevronRight className="size-4 text-text-muted" aria-hidden="true" />
            </button>
          )}
          <label className="flex min-h-16 items-center gap-3 px-4 py-3">
            <FingerprintPattern className={`size-5 ${biometricUsable ? '' : 'text-text-muted'}`} aria-hidden="true" />
            <span className="flex-1">
              <span className="block font-medium">{m.biometric}</span>
              <span className="block text-xs text-text-muted">{biometricHint}</span>
            </span>
            <input
              type="checkbox"
              checked={biometricOn}
              disabled={!biometricUsable}
              onChange={(e) => void toggleBiometric(e.target.checked)}
              className="size-5 accent-primary"
            />
          </label>
        </Section>

        <Section title={m.data}>
          {storageInfo && (
            <div className="flex min-h-16 items-start gap-3 px-4 py-3">
              <HardDrive className={`mt-0.5 size-5 shrink-0 ${storageInfo.safe ? 'text-accent' : 'text-expense'}`} aria-hidden="true" />
              <span className="flex-1">
                <span className="block font-medium">
                  {rich(m.storage, { status: <span className={storageInfo.safe ? 'text-accent' : 'text-expense'}>{storageInfo.label}</span> })}
                </span>
                <span className="block text-xs text-text-muted">{storageInfo.hint}</span>
                {storageInfo.canRequest && (
                  <AsyncButton onClick={protectStorage} spinnerClassName="size-4" className="mt-2 min-h-11 rounded-full border border-border px-4 text-sm font-semibold">
                    {m.protect}
                  </AsyncButton>
                )}
              </span>
            </div>
          )}
          <NavRow to="/lainnya/backup" icon={DatabaseBackup} label={m.backupRestore} />
        </Section>

        <Section title={m.reminders}>
          <NavRow to="/pengingat" icon={Bell} label={m.remindersRow} hint={t.reminders.dailyAt(settings.dailyReminderTime)} />
        </Section>

        <section className="space-y-3 rounded-xl border border-expense/30 bg-surface p-4">
          <h2 className="flex items-center gap-2 font-semibold text-expense">
            <TriangleAlert className="size-5" aria-hidden="true" /> {m.danger}
          </h2>
          <p className="text-sm text-text-muted">{m.dangerHint}</p>
          {deleting ? (
            <>
              <label className="block text-sm">
                {rich(m.typeToConfirm, { word: <b>{m.confirmWord}</b> })}
                <input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoCapitalize="characters" className={inputClass} />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setDeleting(false)} className="min-h-12 rounded-full border border-border font-semibold">
                  {t.common.cancel}
                </button>
                <AsyncButton
                  disabled={confirmText.trim() !== m.confirmWord}
                  onClick={deleteAll}
                  className="flex min-h-12 items-center justify-center gap-2 rounded-full bg-expense font-semibold text-on-expense disabled:opacity-40"
                >
                  {m.deleteAll}
                </AsyncButton>
              </div>
            </>
          ) : (
            <button type="button" onClick={() => setDeleting(true)} className="min-h-12 w-full rounded-full border border-expense/30 font-semibold text-expense">
              {m.deleteAllData}
            </button>
          )}
        </section>

        <p className="text-center text-xs text-text-muted">{m.version(__APP_VERSION__)}</p>
      </main>
      <SaveBar dirty={dirty} onSave={saveChanges} onDiscard={discard} />

      <Sheet open={pinFlow !== null} onClose={() => setPinFlow(null)} title={m.pinSheet[pinFlow ?? 'set']}>
        {pinFlow && <PinFlow key={pinFlow} flow={pinFlow} settings={settings} onDone={() => setPinFlow(null)} />}
      </Sheet>
    </>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 label-caps">{title}</h2>
      <div className="card divide-y divide-border overflow-hidden">{children}</div>
    </section>
  )
}

function NavRow({ to, icon: Icon, label, hint }: { to: string; icon: LucideIcon; label: string; hint?: string }) {
  const pending = usePendingPath(to)
  return (
    <Link to={to} aria-busy={pending || undefined} className="flex min-h-14 items-center gap-3 px-4 py-3 active:bg-surface-muted">
      <Icon className="size-5" aria-hidden="true" />
      <span className="flex-1">
        <span className="block font-medium">{label}</span>
        {hint && <span className="block text-xs text-text-muted">{hint}</span>}
      </span>
      {pending ? <Spinner className="size-4 text-text-muted" /> : <ChevronRight className="size-4 text-text-muted" aria-hidden="true" />}
    </Link>
  )
}

/** set: new → confirm. change: current → new → confirm. remove: current. */
function PinFlow({ flow, settings, onDone }: { flow: 'set' | 'change' | 'remove'; settings: Settings; onDone: () => void }) {
  const [stage, setStage] = useState<'current' | 'new' | 'confirm'>(flow === 'set' ? 'new' : 'current')
  const [value, setValue] = useState('')
  const [first, setFirst] = useState('')
  const [error, setError] = useState<string | null>(null)
  const m = useT().settings

  const submit = async (pin: string) => {
    setError(null)
    if (pin.length < PIN_MIN) return
    if (stage === 'current') {
      const ok = !!settings.pinHash && !!settings.pinSalt && (await verifyPin(pin, settings.pinSalt, settings.pinHash))
      setValue('')
      if (!ok) return setError(m.wrongPin)
      if (flow === 'remove') {
        await setSetting('pinHash', undefined)
        await setSetting('pinSalt', undefined)
        await setSetting('biometricCredentialId', undefined)
        showToast(m.pinOff)
        return onDone()
      }
      return setStage('new')
    }
    if (stage === 'new') {
      setFirst(pin)
      setValue('')
      return setStage('confirm')
    }
    if (pin !== first) {
      setValue('')
      setStage('new')
      return setError(m.pinMismatch)
    }
    // A leftover credential (e.g. kept through a restore) must not switch itself on with a new PIN.
    if (flow === 'set') await setSetting('biometricCredentialId', undefined)
    const salt = newSalt()
    await setSetting('pinSalt', salt)
    await setSetting('pinHash', await hashPin(pin, salt))
    unlock() // don't lock the user out right after setting it
    showToast(m.pinSaved)
    onDone()
  }

  const prompt = m.pinPrompts[stage]
  return (
    <div className="space-y-2 pb-2">
      <p className="text-center font-medium">{prompt}</p>
      <PinPad value={value} onChange={setValue} onSubmit={(v) => void submit(v)} minLength={PIN_MIN} error={error} />
    </div>
  )
}
