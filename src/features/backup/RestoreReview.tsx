import { useLiveQuery } from 'dexie-react-hooks'
import { Eye, EyeOff } from 'lucide-react'
import { useMemo, useState } from 'react'
import { AsyncButton } from '../../components/AsyncButton'
import { ConfirmWord } from '../../components/ConfirmWord'
import { ErrorNote } from '../../components/ErrorNote'
import { showToast } from '../../components/toast'
import { WarningNote } from '../../components/WarningNote'
import { readAllData } from '../../db/backup'
import { applyRestore, planRestore, type OpeningQuestion, type RestoreMode, type RestoreSource, type WalletChange } from '../../db/restore'
import { DataChangedError } from '../../db/snapshots'
import { AmountsHidden, useMoney } from '../../hooks/useMoney'
import { useToday } from '../../hooks/useToday'
import { useT } from '../../i18n/useT'
import { formatDayShortYear } from '../../lib/dates'
import type { OpeningChoice, OpeningChoices } from '../../lib/merge'
import type { Totals } from '../../lib/totals'
import { TooManyMissedNote } from '../recurring/TooManyMissedNote'
import { afterRestore } from './afterRestore'
import { review, type Reviewed } from './reviewed'
import { balanceText, failureText, owedBeforeText, owedText } from './texts'

interface Props {
  source: RestoreSource
  mode: RestoreMode
  onRestored: () => void
}

/**
 * The last step of every restore (FR-9.2): asks which opening balance is right where they differ,
 * shows what the phone has now next to what it gets, and restores after that. The numbers follow
 * the data and the date; when they change by themselves the user has to check them again.
 * It has an eye of its own (FR-4.4), because hidden balances can't be compared.
 */
export function RestoreReview({ source, mode, onRestored }: Props) {
  // Stays on after a restore: from then on the data on the phone is the restored one.
  const [restoring, setRestoring] = useState(false)
  const today = useToday()
  // Not while restoring: it would read everything again after every step, for a preview that is over.
  const phone = useLiveQuery(() => (restoring ? undefined : readAllData()), [restoring])
  const [choices, setChoices] = useState<OpeningChoices>({})
  const [reviewed, setReviewed] = useState<Reviewed>()
  const [typed, setTyped] = useState('')
  const [error, setError] = useState<string | null>(null)
  const { hidden } = useMoney()
  const [shown, setShown] = useState(false)
  const t = useT()
  const m = t.backup

  const preview = useMemo(() => {
    if (!phone) return undefined
    try {
      return planRestore(phone, source.data, mode, choices, today).preview
    } catch (e) {
      console.error('Restore preview failed', e)
      return null
    }
  }, [phone, source, mode, choices, today])

  if (preview && !restoring) {
    const next = review(reviewed, preview)
    if (next !== reviewed) {
      setReviewed(next)
      if (next.outdated) setTyped('')
    }
  }

  if (preview === null) return <ErrorNote>{m.cannotCalculate}</ErrorNote>
  if (!reviewed) return null
  const { now, questions, after } = reviewed.preview
  const needsWord = mode !== 'merge' && now.transactions > 0
  const counted = COUNTED.filter((table) => table !== 'people' || now.people > 0 || !!after?.totals.people)

  const restore = async () => {
    setError(null)
    setRestoring(true)
    try {
      await applyRestore(source, reviewed.preview)
    } catch (e) {
      setRestoring(false)
      if (!(e instanceof DataChangedError)) return setError(failureText(e))
      // Changed at the very last moment: the new numbers follow as soon as the data is read again.
      setTyped('')
      return setReviewed({ ...reviewed, outdated: true })
    }
    await afterRestore()
    showToast(m.restored)
    onRestored()
  }

  const hasAmounts = questions.length > 0 || (after && !after.nothingNew)
  return (
    <AmountsHidden value={hidden && !shown}>
      <div className="space-y-4">
        {hidden && hasAmounts && (
          <button type="button" onClick={() => setShown(!shown)} className="flex min-h-11 items-center gap-2 text-[13px] font-semibold text-accent">
            {shown ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />} {shown ? t.common.hideAmounts : t.common.showAmounts}
          </button>
        )}
        {questions.length > 0 && (
          <div className="space-y-3">
            <p className="text-sm">{m.openingIntro}</p>
            {questions.map((question) => (
              <OpeningFieldset key={question.id} question={question} value={choices[question.id]} onChange={(side) => setChoices({ ...choices, [question.id]: side })} />
            ))}
          </div>
        )}
        {!after && <p className="text-sm text-text-muted">{m.chooseOpening}</p>}
        {after?.nothingNew && <p className="text-sm font-medium">{m.nothingNew}</p>}
        {after && !after.nothingNew && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <TotalsColumn title={m.now} totals={now} counted={counted} />
              <TotalsColumn title={m.after} totals={after.totals} counted={counted} />
            </div>
            {after.caughtUp > 0 && <p className="text-xs text-text-muted">{m.caughtUp(after.caughtUp)}</p>}
            {after.tooManyMissed && <TooManyMissedNote missed={after.tooManyMissed} />}
            <Balances title={m.walletBalances} wallets={after.wallets.filter((wallet) => !wallet.person)} />
            <Balances title={m.peopleAfter} wallets={after.wallets.filter((wallet) => wallet.person)} />
            {error && <ErrorNote>{error}</ErrorNote>}
            {reviewed.outdated ? (
              <>
                <WarningNote>{m.recalculated}</WarningNote>
                <button type="button" onClick={() => setReviewed({ ...reviewed, outdated: false })} className="min-h-12 w-full rounded-full border border-border font-semibold">
                  {m.checkedAgain}
                </button>
              </>
            ) : (
              <>
                {needsWord && <ConfirmWord text={m.typeToReplace} word={m.replaceWord} value={typed} onChange={setTyped} />}
                <AsyncButton
                  disabled={needsWord && typed.trim() !== m.replaceWord}
                  onClick={restore}
                  className="flex min-h-12 w-full items-center justify-center rounded-full bg-primary font-semibold text-on-primary disabled:opacity-40"
                >
                  {{ replace: m.replaceButton, merge: m.mergeButton, version: m.versionButton }[mode]}
                </AsyncButton>
              </>
            )}
          </>
        )}
      </div>
    </AmountsHidden>
  )
}

/** Both opening balances of one wallet, with what each makes of its balance. Nothing is chosen beforehand. */
function OpeningFieldset({ question, value, onChange }: { question: OpeningQuestion; value: OpeningChoice | undefined; onChange: (side: OpeningChoice) => void }) {
  const m = useT().backup
  const money = useMoney()
  const { name, person, result } = question
  return (
    <fieldset className="rounded-xl border border-border px-3 pb-2">
      <legend className="px-1 text-sm font-semibold">{name}</legend>
      {(['phone', 'backup'] as const).map((side) => (
        <label key={side} className="flex items-start gap-3 py-2">
          <input type="radio" name={`opening-${question.id}`} checked={value === side} onChange={() => onChange(side)} className="mt-0.5 size-5 shrink-0 accent-primary" />
          <span className="min-w-0 text-[13px]">
            <span className="block text-sm font-semibold">{m.openingFrom[side]}</span>
            <span className="block">{person ? owedBeforeText(question[side], money) : m.openingSince(balanceText(question[side].initialBalance, money), formatDayShortYear(question[side].initialDate))}</span>
            <span className="block text-text-muted">{person ? m.owedResult(owedText(result[side], money, name)) : m.openingResult(balanceText(result[side], money))}</span>
          </span>
        </label>
      ))}
    </fieldset>
  )
}

/** The counts under the balance, in this order. People are only there when there are any. */
const COUNTED = ['transactions', 'wallets', 'people', 'categories', 'budgets', 'recurring'] as const

function TotalsColumn({ title, totals, counted }: { title: string; totals: Totals; counted: readonly (typeof COUNTED)[number][] }) {
  const t = useT()
  const money = useMoney()
  return (
    <section className="min-w-0 rounded-xl border border-border bg-surface-muted p-3">
      <h3 className="label-caps">{title}</h3>
      <p className="mt-2 text-xs text-text-muted">{t.wallets.totalBalance}</p>
      <p className="font-semibold break-words">{balanceText(totals.balance, money)}</p>
      <ul className="mt-2 space-y-0.5 text-[13px] text-text-muted">
        {counted.map((table) => (
          <li key={table}>
            <b className="text-text">{totals[table]}</b> {t.backup.counts[table](totals[table])}
          </li>
        ))}
      </ul>
    </section>
  )
}

function Balances({ title, wallets }: { title: string; wallets: WalletChange[] }) {
  if (!wallets.length) return null
  return (
    <section>
      <h3 className="label-caps">{title}</h3>
      <ul className="divide-y divide-border">
        {wallets.map((wallet) => (
          <WalletRow key={wallet.id} wallet={wallet} />
        ))}
      </ul>
    </section>
  )
}

function WalletRow({ wallet: { name, person, archived, now, after } }: { wallet: WalletChange }) {
  const t = useT()
  const m = t.backup
  const money = useMoney()
  const textOf = person ? owedText : balanceText
  return (
    <li className="flex items-start justify-between gap-3 py-2 text-sm">
      <span className="min-w-0 break-words">
        {name}
        {archived && <span className="text-text-muted"> ({t.common.archivedTag})</span>}
      </span>
      <span className="max-w-[60%] shrink-0 text-right">
        <span className="block font-semibold">{after === undefined ? m.walletGone : textOf(after, money)}</span>
        <span className="block text-xs text-text-muted">{now === undefined ? (person ? m.personNew : m.walletNew) : now === after ? m.balanceSame : m.balanceNow(textOf(now, money))}</span>
      </span>
    </li>
  )
}
