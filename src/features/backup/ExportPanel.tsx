import { useLiveQuery } from 'dexie-react-hooks'
import { FileSpreadsheet, FileText } from 'lucide-react'
import { useMemo, useState } from 'react'
import { AsyncButton } from '../../components/AsyncButton'
import { downloadFile } from '../../components/download'
import { ErrorNote } from '../../components/ErrorNote'
import { PageLoading } from '../../components/PageLoading'
import { DateInput, Field, inputClass } from '../../components/Pickers'
import { SelectField } from '../../components/SelectField'
import { shareFile } from '../../components/share'
import { showToast } from '../../components/toast'
import { WarningNote } from '../../components/WarningNote'
import { useCategories, useWallets } from '../../db/hooks'
import { db } from '../../db/schema'
import { useSettings } from '../../db/settings'
import { useToday } from '../../hooks/useToday'
import { getLocale } from '../../i18n'
import { useT } from '../../i18n/useT'
import type { Narrowing } from '../../lib/filter'
import { periodConfig } from '../../lib/period'
import { selectTransactions } from '../../lib/report'
import { isScheduled } from '../../lib/scheduled'
import { dateProblem } from '../../lib/validation'
import { walletOptions } from '../people/walletOptions'
import { makeExport, resolveChoice, type ExportKind } from './exportFile'
import type { ExportChoice } from './exportLink'
import { MadeFile, SendButton } from './MadeFile'

const PERIODS = ['current', 'previous', 'all', 'custom'] as const

interface Props {
  kind: ExportKind
  choice: ExportChoice
  onChange: (choice: ExportChoice) => void
  /** Filters that were on in Riwayat and don't count here. */
  narrowed: Narrowing[]
}

/**
 * Transactions as a table (FR-9.3) or a report (FR-9.8): choose the period and wallet, make the
 * file, then share it. The file is made first for the same reason as a backup, but it is none:
 * nothing here touches the last backup or its reminder.
 */
export function ExportPanel({ kind, choice, onChange, narrowed }: Props) {
  const today = useToday()
  const settings = useSettings()
  const wallets = useWallets()
  const categories = useCategories()
  const transactions = useLiveQuery(() => db.transactions.toArray())
  const [made, setMade] = useState<{ file: File; of: object } | null>(null)
  const [error, setError] = useState<{ text: string; of: object } | null>(null)
  const t = useT()
  const m = t.backup

  const { walletId } = choice
  const resolved = settings && wallets && transactions && resolveChoice(choice, wallets, transactions, periodConfig(settings), today)
  const [start, end, period] = [resolved?.selection.start, resolved?.selection.end, resolved?.period]
  /** All that the file is made of. When any of it changes, a file that was made is no longer what is on the screen. */
  const content = useMemo(() => {
    if (!start || !end || !period || !wallets || !categories || !transactions) return undefined
    const selection = { start, end, walletId }
    const selected = selectTransactions(transactions, selection)
    return { kind, input: { wallets, categories, transactions, selection, period, today }, count: selected.length, scheduled: selected.filter((tx) => isScheduled(tx, today)).length }
  }, [kind, start, end, period, walletId, wallets, categories, transactions, today])
  if (!content || !wallets) return <PageLoading />

  const { input, count, scheduled } = content
  // Only of dates that were picked here: a file of all time may start with a year that no form takes any more.
  const wrongDate = choice.period === 'custom' ? dateProblem(choice.from, choice.to) : null
  const make = async () => {
    setError(wrongDate ? { text: wrongDate, of: content } : null)
    if (wrongDate) return
    try {
      setMade({ file: await makeExport(kind, input), of: content })
    } catch (e) {
      // The part that makes a PDF couldn't be loaded, for example.
      console.error('Making the file failed', e)
      setError({ text: m.exportFailed, of: content })
    }
  }

  const wallet = walletId ? wallets.find((w) => w.id === walletId)?.name : t.common.allWallets
  return (
    <div className="space-y-4">
      <SelectField
        label={t.report.period}
        value={choice.period}
        // Your own dates start from those that were on the screen.
        onChange={(value) => onChange(value === 'custom' ? { ...choice, period: value, from: choice.from ?? start, to: choice.to ?? end } : { ...choice, period: value })}
        options={PERIODS.map((value) => ({ value, label: m.periods[value] }))}
        hint={choice.period === 'custom' ? undefined : period}
      />
      {choice.period === 'custom' && (
        // Below each other where a phone is too narrow to show both years.
        <div className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-3">
          <Field label={m.from}>
            <DateInput value={start} max={end} onChange={(e) => e.target.value && onChange({ ...choice, from: e.target.value })} className={inputClass} />
          </Field>
          <Field label={m.to}>
            <DateInput value={end} min={start} onChange={(e) => e.target.value && onChange({ ...choice, to: e.target.value })} className={inputClass} />
          </Field>
        </div>
      )}
      <SelectField
        label={t.common.wallet}
        value={walletId ?? ''}
        onChange={(value) => onChange({ ...choice, walletId: value || undefined })}
        options={[{ value: '', label: t.common.allWallets }, ...walletOptions(wallets, t.people.group, (w) => ({ detail: w.archived ? t.common.archivedTag : undefined }))]}
      />
      {narrowed.length > 0 && <WarningNote>{m.notFollowed(new Intl.ListFormat(getLocale()).format(narrowed.map((name) => m.filters[name])))}</WarningNote>}
      <p className="text-sm font-semibold" aria-live="polite">
        {count ? m.included(count, scheduled) : (wrongDate ?? m.noTxInRange)}
      </p>
      {error?.of === content && <ErrorNote>{error.text}</ErrorNote>}
      <WarningNote>{m.exportNotProtected}</WarningNote>
      {made?.of === content ? (
        <ReadyExport file={made.file} kind={kind} detail={[period, wallet].filter(Boolean).join(' • ')} onDone={() => setMade(null)} />
      ) : (
        <AsyncButton disabled={!count} onClick={make} className="flex min-h-12 w-full items-center justify-center rounded-full bg-primary font-semibold text-on-primary disabled:opacity-50">
          {m.makeExport[kind]}
        </AsyncButton>
      )}
    </div>
  )
}

/** Shares the file, or downloads it where a browser doesn't share it. */
function ReadyExport({ file, kind, detail, onDone }: { file: File; kind: ExportKind; detail: string; onDone: () => void }) {
  const [downloaded, setDownloaded] = useState<'refused' | 'asked' | null>(null)
  const t = useT()
  const m = t.backup

  const download = (why: 'refused' | 'asked') => {
    downloadFile(file.name, file, file.type)
    setDownloaded(why)
  }
  const share = async () => {
    const result = await shareFile(file)
    if (result === 'refused') download(result)
    if (result !== 'shared') return
    showToast(m.exportShared)
    onDone()
  }

  return (
    <MadeFile file={file} icon={kind === 'csv' ? FileSpreadsheet : FileText} detail={detail}>
      {downloaded ? (
        <>
          <p>
            {downloaded === 'refused' && m.exportRefused} {m.exportDownloaded}
          </p>
          <button type="button" onClick={() => download(downloaded)} className="min-h-12 w-full rounded-full border border-border font-semibold active:bg-surface-muted">
            {m.downloadAgain}
          </button>
        </>
      ) : (
        <SendButton file={file} onShare={share} onDownload={() => download('asked')} />
      )}
      <button type="button" onClick={onDone} className="min-h-12 w-full rounded-full border border-border font-semibold active:bg-surface-muted">
        {downloaded ? t.common.close : t.common.cancel}
      </button>
    </MadeFile>
  )
}
