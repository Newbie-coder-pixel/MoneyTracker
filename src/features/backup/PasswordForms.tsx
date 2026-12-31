import { Copy, Eye, EyeOff, KeyRound } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { AsyncButton } from '../../components/AsyncButton'
import { ErrorNote } from '../../components/ErrorNote'
import { Spinner } from '../../components/Spinner'
import { showToast } from '../../components/toast'
import { useAsyncAction } from '../../components/useAsyncAction'
import { WarningNote } from '../../components/WarningNote'
import { useT } from '../../i18n/useT'
import { passwordAccount } from '../../lib/backup'
import { CannotOpenError, PASSWORD_MIN, passwordProblem } from '../../lib/protectedBackup'
import { opensWith } from './backupFile'
import { anotherPassword, generatedPassword } from './generatedPassword'

// The app keeps a password no longer than its form is open (a generated one a little longer, see
// generatedPassword.ts). Making a file and opening one have different fields on purpose:
// - Making one: plain text that CSS hides. An iPhone fills a real password field with a password
//   of its own, which nobody has seen, and keeps it hidden whatever the eye button does.
// - Opening one: a real password field, so the phone can fill in what it has saved.

/** Without this, the text is shown: better read by someone else than never seen by its owner. */
const CAN_HIDE = CSS.supports('-webkit-text-security', 'disc')

const SUBMIT = 'flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-primary text-base font-semibold text-on-primary disabled:opacity-40'
const SECONDARY = 'flex min-h-12 items-center justify-center gap-2 rounded-full border border-border px-3 font-semibold active:bg-surface-muted'

/**
 * Keeps an iPhone from putting its text replacements ("omw") in the place of what is typed. It
 * does that in plain text but not in password fields, so the same password would differ there.
 */
function onlyWhatIsTyped(input: HTMLInputElement) {
  const refuse = (e: InputEvent) => {
    if (e.inputType === 'insertReplacementText') e.preventDefault()
  }
  input.addEventListener('beforeinput', refuse)
  return () => input.removeEventListener('beforeinput', refuse)
}

interface FieldProps {
  label: string
  value: string
  onChange: (value: string) => void
  shown: boolean
  onToggle: () => void
}

/** A password with an eye button; `saved` is for one that the phone may fill in. */
function PasswordField({ label, value, onChange, shown, onToggle, saved = false }: FieldProps & { saved?: boolean }) {
  const id = useId()
  const m = useT().backup
  const hidden = !shown && (saved || CAN_HIDE)
  return (
    <div>
      <label htmlFor={id} className="label-caps block">
        {label}
      </label>
      <div className="relative mt-1.5">
        <input
          // A field that was filled in by the phone may stay hidden as plain text too, so the eye makes a new one.
          key={saved && hidden ? 'hidden' : 'text'}
          ref={onlyWhatIsTyped}
          id={id}
          type={saved && hidden ? 'password' : 'text'}
          name={saved ? 'password' : undefined}
          autoComplete={saved ? 'current-password' : 'off'}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          {...{ writingsuggestions: 'false' }}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={`min-h-12 w-full rounded-xl border border-border bg-surface pl-4 text-base outline-none focus-visible:border-text ${saved || CAN_HIDE ? 'pr-12' : 'pr-4'} ${!saved && hidden ? 'hidden-text' : ''}`}
        />
        {(saved || CAN_HIDE) && (
          <button type="button" onClick={onToggle} aria-label={shown ? m.hidePassword : m.showPassword} className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-xl text-text-muted">
            {shown ? <EyeOff className="size-5" aria-hidden="true" /> : <Eye className="size-5" aria-hidden="true" />}
          </button>
        )}
      </div>
    </div>
  )
}

function Form({ onSubmit, children }: { onSubmit: () => void; children: ReactNode }) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit()
      }}
      className="space-y-3 text-sm"
    >
      {children}
    </form>
  )
}

/**
 * Asks for a new password, typed twice or generated, or none (null). The file is only made once
 * the user says that the password is saved, because nothing else keeps it. One choice at a time:
 * making the file takes a moment.
 */
export function NewPasswordForm({ onChoose, onCancel }: { onChoose: (password: string | null) => Promise<void>; onCancel: () => void }) {
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [generated, setGenerated] = useState<string | null>(null)
  const [shown, setShown] = useState(false)
  const [isSaved, setIsSaved] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const { busy, showSpinner, run } = useAsyncAction()
  const t = useT()
  const m = t.backup

  /** Every change goes through here: what was said to be saved is then no longer what the file gets. */
  const change = <T,>(set: (value: T) => void) => (value: T) => {
    set(value)
    setIsSaved(false)
    setProblem(null)
  }
  const setNew = change(setGenerated)

  const submit = () => {
    const wrong = generated ? null : passwordProblem(password, again)
    setProblem(wrong)
    return wrong ? undefined : onChoose(generated ?? password)
  }

  return (
    <Form onSubmit={() => void run(submit)}>
      <p className="text-text-muted">{m.passwordIntro}</p>
      {generated ? (
        <GeneratedPassword password={generated} onAnother={() => setNew(anotherPassword())} onType={() => setNew(null)} />
      ) : (
        <>
          <PasswordField label={m.newPassword(PASSWORD_MIN)} value={password} onChange={change(setPassword)} shown={shown} onToggle={() => setShown(!shown)} />
          <PasswordField label={m.repeatPassword} value={again} onChange={change(setAgain)} shown={shown} onToggle={() => setShown(!shown)} />
          <button type="button" onClick={() => setNew(generatedPassword())} className={`w-full ${SECONDARY}`}>
            <KeyRound className="size-5" aria-hidden="true" /> {m.strongPassword}
          </button>
        </>
      )}
      <WarningNote>{m.forgottenPassword}</WarningNote>
      {problem && <ErrorNote>{problem}</ErrorNote>}
      <label className="flex min-h-12 items-center gap-3 rounded-xl border border-border px-4 py-2 font-semibold">
        <input type="checkbox" checked={isSaved} onChange={(e) => setIsSaved(e.target.checked)} className="size-5 shrink-0 accent-primary" /> {m.passwordSaved}
      </label>
      <button type="submit" disabled={!isSaved} aria-busy={busy || undefined} className={SUBMIT}>
        {showSpinner && <Spinner />} {m.makeProtected}
      </button>
      <div className="grid grid-cols-[auto_1fr] gap-2">
        <button type="button" onClick={() => void run(onCancel)} className={`px-5 ${SECONDARY}`}>
          {t.common.cancel}
        </button>
        <button type="button" onClick={() => void run(() => onChoose(null))} className={SECONDARY}>
          {m.withoutPassword}
        </button>
      </div>
    </Form>
  )
}

/** A password of the app itself, in full: the user has to see what is needed to open the file. */
function GeneratedPassword({ password, onAnother, onType }: { password: string; onAnother: () => void; onType: () => void }) {
  const id = useId()
  const [notCopied, setNotCopied] = useState(false)
  const m = useT().backup

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(password)
      setNotCopied(false)
      showToast(m.copied)
    } catch {
      setNotCopied(true)
    }
  }

  return (
    <div className="space-y-3">
      <div>
        <label htmlFor={id} className="label-caps block">
          {m.generatedPassword}
        </label>
        <output id={id} className="mt-1.5 block rounded-xl border border-border bg-surface-muted px-4 py-3 font-mono text-lg break-words select-all">
          {password}
        </output>
      </div>
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <AsyncButton icon={<Copy className="size-5" aria-hidden="true" />} onClick={copy} className={SECONDARY}>
          {m.copy}
        </AsyncButton>
        <button type="button" onClick={onAnother} className={SECONDARY}>
          {m.anotherPassword}
        </button>
      </div>
      {notCopied && <ErrorNote>{m.notCopied}</ErrorNote>}
      <p className="text-text-muted">{m.generatedHint}</p>
      <button type="button" onClick={onType} className="min-h-11 font-semibold text-accent">
        {m.typeMyself}
      </button>
    </div>
  )
}

/** Lets the user find out now whether the password that was saved opens the file (FR-9.7). Changes no data. */
export function TryFile({ file }: { file: File }) {
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [shown, setShown] = useState(false)
  const [tried, setTried] = useState<{ password: string; opens: boolean } | null>(null)
  const { busy, showSpinner, run } = useAsyncAction()
  const m = useT().backup

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`w-full ${SECONDARY}`}>
        {m.tryFile}
      </button>
    )
  }
  // An answer is only about the very password that was tried.
  const opens = tried?.password === password ? tried.opens : null
  return (
    <Form onSubmit={() => void run(async () => setTried({ password, opens: await opensWith(file, password) }))}>
      <PasswordField label={m.tryPassword} value={password} onChange={setPassword} shown={shown} onToggle={() => setShown(!shown)} />
      {opens === true && (
        <p role="status" className="rounded-xl bg-accent-soft px-4 py-3 text-accent">
          {m.tryOpens}
        </p>
      )}
      {opens === false && <ErrorNote>{m.tryFails}</ErrorNote>}
      <button type="submit" disabled={!password} aria-busy={busy || undefined} className={`w-full disabled:opacity-50 ${SECONDARY}`}>
        {showSpinner && <Spinner />} {m.tryOpen}
      </button>
    </Form>
  )
}

/** Asks for the password of a protected file, again and again until `onOpen` doesn't reject. Its name helps to find the right one. */
export function OpenPasswordForm({ fileName, onOpen }: { fileName: string; onOpen: (password: string) => Promise<void> }) {
  const [password, setPassword] = useState('')
  const [shown, setShown] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { busy, showSpinner, run } = useAsyncAction()
  const m = useT().backup
  // What a password manager has kept the password under, a different one for every file.
  const account = passwordAccount(fileName)

  const submit = async () => {
    setError(null)
    setShown(false)
    try {
      await onOpen(password)
    } catch (e) {
      setError(e instanceof CannotOpenError ? e.message : m.unreadable)
    }
  }

  return (
    <Form onSubmit={() => void run(submit)}>
      {account && <input type="text" name="username" autoComplete="username" value={account} readOnly tabIndex={-1} aria-hidden="true" className="sr-only" />}
      <p className="font-medium break-words">{m.protectedFile(fileName)}</p>
      <PasswordField saved label={m.filePassword} value={password} onChange={setPassword} shown={shown} onToggle={() => setShown(!shown)} />
      {error && <ErrorNote>{error}</ErrorNote>}
      <button type="submit" disabled={!password} aria-busy={busy || undefined} className={SUBMIT}>
        {showSpinner && <Spinner />} {m.openFile}
      </button>
    </Form>
  )
}
