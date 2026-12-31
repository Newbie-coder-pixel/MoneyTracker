import { Copy, Eye, EyeOff } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { AsyncButton } from '../../components/AsyncButton'
import { bringIntoView } from '../../components/bringIntoView'
import { ErrorNote } from '../../components/ErrorNote'
import { Spinner } from '../../components/Spinner'
import { showToast } from '../../components/toast'
import { useAsyncAction } from '../../components/useAsyncAction'
import { WarningNote } from '../../components/WarningNote'
import { useT } from '../../i18n/useT'
import { passwordAccount } from '../../lib/backup'
import { CannotOpenError, isSmartPunctuation, PASSWORD_MIN, passwordProblem, plainTyping, strongPassword } from '../../lib/protectedBackup'
import { opensWith } from './backupFile'
import { changePassword, newPassword, type NewPassword } from './newPassword'

// Making a file and opening one have different fields on purpose:
// - A new password is never in an input, not even in a text field that CSS hides. An iPhone takes
//   such a field over: it fills in a password of its own, which nobody has seen, and keeps that
//   hidden whatever the eye button does. So a new password is plain text, or typed in a textarea.
// - Opening a file has a real password field, so the phone can fill in what it has saved.

const SUBMIT = 'flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-primary text-base font-semibold text-on-primary disabled:opacity-40'
const SECONDARY = 'flex min-h-12 items-center justify-center gap-2 rounded-full border border-border px-3 font-semibold active:bg-surface-muted'

/** Keeps a phone from changing what is typed. Where there is no spelling check, an iPhone leaves out its smart punctuation too. */
const AS_TYPED = { autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false, writingsuggestions: 'false' }

/** Says what is about to change in a field. The onBeforeInput of React is another event. */
function beforeInput(field: HTMLElement, check: (e: InputEvent) => void) {
  field.addEventListener('beforeinput', check)
  return () => field.removeEventListener('beforeinput', check)
}

/** Refuses a text replacement. An iPhone has selected the word that it wanted to replace, and the next letter would take its place. */
function keepWord(e: InputEvent, field: HTMLInputElement | HTMLTextAreaElement) {
  e.preventDefault()
  field.setSelectionRange(field.selectionEnd, field.selectionEnd)
}

/**
 * Keeps an iPhone from putting its text replacements ("omw") in the place of what is typed. It
 * does that in plain text but not in password fields, so the same password would differ there.
 */
const onlyWhatIsTyped = (input: HTMLInputElement) =>
  beforeInput(input, (e) => {
    if (e.inputType === 'insertReplacementText') keepWord(e, input)
  })

/**
 * The same for a new password, but smart punctuation may come in there: refused, a hyphen could get
 * lost, and `TypedPassword` puts it right. Enter closes the keyboard instead of adding a line.
 */
const onlyWhatIsTypedOnOneLine = (field: HTMLTextAreaElement) =>
  beforeInput(field, (e) => {
    if (e.inputType === 'insertReplacementText' && !isSmartPunctuation(e.data)) keepWord(e, field)
    if (e.inputType !== 'insertLineBreak') return
    e.preventDefault()
    field.blur()
  })

interface PasswordFieldProps {
  fileName: string
  label: string
  value: string
  onChange: (value: string) => void
  shown: boolean
  onToggle: () => void
}

/** The password of a file that is there already, for the phone to fill in, with an eye button. */
function PasswordField({ fileName, label, value, onChange, shown, onToggle }: PasswordFieldProps) {
  const id = useId()
  const m = useT().backup
  // What a password manager has kept the password under, a different one for every file.
  const account = passwordAccount(fileName)
  return (
    <div>
      {account && <input type="text" name="username" autoComplete="username" value={account} readOnly tabIndex={-1} aria-hidden="true" className="sr-only" />}
      <label htmlFor={id} className="label-caps block">
        {label}
      </label>
      <div className="relative mt-1.5">
        <input
          // An iPhone may keep a field that it has filled in hidden, whatever its type, so the eye makes a new one.
          key={shown ? 'text' : 'password'}
          ref={onlyWhatIsTyped}
          id={id}
          type={shown ? 'text' : 'password'}
          name="password"
          autoComplete="current-password"
          {...AS_TYPED}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="min-h-12 w-full rounded-xl border border-border bg-surface pr-12 pl-4 text-base outline-none focus-visible:border-text"
        />
        <button type="button" onClick={onToggle} aria-label={shown ? m.hidePassword : m.showPassword} className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-xl text-text-muted">
          {shown ? <EyeOff className="size-5" aria-hidden="true" /> : <Eye className="size-5" aria-hidden="true" />}
        </button>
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
 * Shows the password of a new file, or lets the user type one, or none (null). The file is only
 * made once the user says that the password is saved, because nothing else keeps it. One choice at
 * a time: making the file takes a moment.
 */
export function NewPasswordForm({ onChoose, onCancel }: { onChoose: (password: string | null) => Promise<void>; onCancel: () => void }) {
  const [{ generated, typed }, setPassword] = useState(newPassword)
  const [isSaved, setIsSaved] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const { busy, showSpinner, run } = useAsyncAction()
  const t = useT()
  const m = t.backup

  /** Every change goes through here: what was said to be saved is then no longer what the file gets. */
  const change = (to: Partial<NewPassword>) => {
    setPassword(changePassword(to))
    setIsSaved(false)
    setProblem(null)
  }

  const submit = () => {
    const wrong = typed === null ? null : passwordProblem(typed)
    setProblem(wrong)
    return wrong ? undefined : onChoose(typed ?? generated)
  }

  return (
    <Form onSubmit={() => void run(submit)}>
      <p className="text-text-muted">{m.passwordIntro}</p>
      {typed === null ? (
        <GeneratedPassword password={generated} onAnother={() => change({ generated: strongPassword() })} />
      ) : (
        <TypedPassword value={typed} onChange={(text) => change({ typed: text })} />
      )}
      <button type="button" onClick={() => change({ typed: typed === null ? '' : null })} className="min-h-11 font-semibold text-accent">
        {typed === null ? m.typeMyself : m.strongPassword}
      </button>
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

/** A password of the app itself, in full and on the screen at once: the user has to see what is needed to open the file. */
function GeneratedPassword({ password, onAnother }: { password: string; onAnother: () => void }) {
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
    <div ref={bringIntoView} className="scroll-mt-[calc(5rem+env(safe-area-inset-top))] scroll-mb-4 space-y-3">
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
    </div>
  )
}

/** A password of the user's own, on one line that is never hidden: what is in this field is exactly what the file gets. */
function TypedPassword({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const id = useId()
  const m = useT().backup

  const edit = (field: HTMLTextAreaElement, inputType: string) => {
    const [upToCaret, rest] = [field.value.slice(0, field.selectionEnd), field.value.slice(field.selectionEnd)].map((text) => text.replace(/[\r\n]/g, ''))
    // Pasted, or brought back by undo, it is kept somewhere else just like that.
    const isTyped = /^insert(?!From)/.test(inputType)
    const plain = isTyped ? plainTyping(value.slice(0, value.length - rest.length), upToCaret) : upToCaret
    const text = plain + rest
    if (text !== field.value) {
      // Left to React, the caret would jump to the end.
      field.value = text
      field.setSelectionRange(plain.length, plain.length)
    }
    onChange(text)
  }

  return (
    <div>
      <label htmlFor={id} className="label-caps block">
        {m.newPassword(PASSWORD_MIN)}
      </label>
      <textarea
        ref={onlyWhatIsTypedOnOneLine}
        id={id}
        rows={1}
        wrap="off"
        // A browser doesn't store what is in a field with "off", to have it there after a restart.
        autoComplete="off"
        {...AS_TYPED}
        enterKeyHint="done"
        autoFocus={!value}
        value={value}
        onChange={(e) => edit(e.target, (e.nativeEvent as InputEvent).inputType)}
        className="mt-1.5 block min-h-12 w-full resize-none rounded-xl border border-border bg-surface px-4 py-2.5 text-base outline-none [scrollbar-width:none] focus-visible:border-text"
      />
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
  const submit = async () => {
    setShown(false)
    setTried({ password, opens: await opensWith(file, password) })
  }
  return (
    <Form onSubmit={() => void run(submit)}>
      <PasswordField fileName={file.name} label={m.tryPassword} value={password} onChange={setPassword} shown={shown} onToggle={() => setShown(!shown)} />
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
      <p className="font-medium break-words">{m.protectedFile(fileName)}</p>
      <PasswordField fileName={fileName} label={m.filePassword} value={password} onChange={setPassword} shown={shown} onToggle={() => setShown(!shown)} />
      {error && <ErrorNote>{error}</ErrorNote>}
      <button type="submit" disabled={!password} aria-busy={busy || undefined} className={SUBMIT}>
        {showSpinner && <Spinner />} {m.openFile}
      </button>
    </Form>
  )
}
