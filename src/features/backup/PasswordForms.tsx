import { Eye, EyeOff } from 'lucide-react'
import { useId, useState, type ComponentProps, type ReactNode } from 'react'
import { ErrorNote } from '../../components/ErrorNote'
import { Spinner } from '../../components/Spinner'
import { useAsyncAction } from '../../components/useAsyncAction'
import { WarningNote } from '../../components/WarningNote'
import { useT } from '../../i18n/useT'
import { passwordAccount } from '../../lib/backup'
import { CannotOpenError, PASSWORD_MIN, passwordProblem } from '../../lib/protectedBackup'

// Real password fields in a real form, so the phone's password manager can offer to save a new
// password and fill it in later. The app itself keeps a password no longer than its form is open.

type FieldProps = ComponentProps<'input'> & { label: string; shown: boolean; onToggle: () => void }

function PasswordField({ label, shown, onToggle, ...input }: FieldProps) {
  const id = useId()
  const m = useT().backup
  return (
    <div>
      <label htmlFor={id} className="label-caps block">
        {label}
      </label>
      <div className="relative mt-1.5">
        <input
          id={id}
          type={shown ? 'text' : 'password'}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className="min-h-12 w-full rounded-xl border border-border bg-surface pr-12 pl-4 text-base outline-none focus-visible:border-text"
          {...input}
        />
        <button type="button" onClick={onToggle} aria-label={shown ? m.hidePassword : m.showPassword} className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-xl text-text-muted">
          {shown ? <EyeOff className="size-5" aria-hidden="true" /> : <Eye className="size-5" aria-hidden="true" />}
        </button>
      </div>
    </div>
  )
}

/**
 * The hidden field is what a password manager keeps the password under. It is different for every
 * file, or the password of the next one would take the place of this one.
 */
function PasswordForm({ fileName, onSubmit, children }: { fileName: string; onSubmit: () => void; children: ReactNode }) {
  const account = passwordAccount(fileName)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit()
      }}
      className="space-y-3 text-sm"
    >
      {account && <input type="text" name="username" autoComplete="username" value={account} readOnly tabIndex={-1} aria-hidden="true" className="sr-only" />}
      {children}
    </form>
  )
}

const SUBMIT = 'flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-primary text-base font-semibold text-on-primary disabled:opacity-40'

/** Asks for a new password, typed twice, or none (null). One choice at a time: making the file takes a moment. */
export function NewPasswordForm({ fileName, onChoose, onCancel }: { fileName: string; onChoose: (password: string | null) => Promise<void>; onCancel: () => void }) {
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [shown, setShown] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const { busy, showSpinner, run } = useAsyncAction()
  const t = useT()
  const m = t.backup

  const submit = () => {
    const wrong = passwordProblem(password, again)
    setProblem(wrong)
    if (wrong) return
    // A password manager only looks at fields that hide what is in them.
    setShown(false)
    return onChoose(password)
  }

  return (
    <PasswordForm fileName={fileName} onSubmit={() => void run(submit)}>
      <p className="text-text-muted">{m.passwordIntro}</p>
      <PasswordField label={m.newPassword(PASSWORD_MIN)} name="new-password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} shown={shown} onToggle={() => setShown(!shown)} />
      <PasswordField label={m.repeatPassword} name="repeat-password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} shown={shown} onToggle={() => setShown(!shown)} />
      <WarningNote>{m.forgottenPassword}</WarningNote>
      {problem && <ErrorNote>{problem}</ErrorNote>}
      <button type="submit" aria-busy={busy || undefined} className={SUBMIT}>
        {showSpinner && <Spinner />} {m.makeProtected}
      </button>
      <div className="grid grid-cols-[auto_1fr] gap-2">
        <button type="button" onClick={() => void run(onCancel)} className="min-h-12 rounded-full border border-border px-5 font-semibold active:bg-surface-muted">
          {t.common.cancel}
        </button>
        <button type="button" onClick={() => void run(() => onChoose(null))} className="min-h-12 rounded-full border border-border px-3 font-semibold active:bg-surface-muted">
          {m.withoutPassword}
        </button>
      </div>
    </PasswordForm>
  )
}

/** Asks for the password of a protected file, again and again until `onOpen` doesn't reject. Its name helps to find the right one. */
export function OpenPasswordForm({ fileName, onOpen }: { fileName: string; onOpen: (password: string) => Promise<void> }) {
  const [password, setPassword] = useState('')
  const [shown, setShown] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { busy, showSpinner, run } = useAsyncAction()
  const m = useT().backup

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
    <PasswordForm fileName={fileName} onSubmit={() => void run(submit)}>
      <p className="font-medium break-words">{m.protectedFile(fileName)}</p>
      <PasswordField label={m.filePassword} name="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} shown={shown} onToggle={() => setShown(!shown)} />
      {error && <ErrorNote>{error}</ErrorNote>}
      <button type="submit" disabled={!password} aria-busy={busy || undefined} className={SUBMIT}>
        {showSpinner && <Spinner />} {m.openFile}
      </button>
    </PasswordForm>
  )
}
