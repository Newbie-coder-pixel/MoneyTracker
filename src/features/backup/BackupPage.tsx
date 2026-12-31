import { useLiveQuery } from 'dexie-react-hooks'
import { DatabaseBackup, FileSpreadsheet, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { AppHeader } from '../../components/AppHeader'
import { AsyncButton } from '../../components/AsyncButton'
import { downloadFile } from '../../components/download'
import { ErrorNote } from '../../components/ErrorNote'
import { DateInput, Field, inputClass } from '../../components/Pickers'
import { useCategoryMap, useWalletMap } from '../../db/hooks'
import { db } from '../../db/schema'
import { useDefaulted, useToday } from '../../hooks/useToday'
import { transactionsToCsv } from '../../lib/csv'
import { addDays } from '../../lib/dates'
import { dateProblem } from '../../lib/validation'
import { useT } from '../../i18n/useT'
import { BackupPanel } from './BackupPanel'
import { EarlierVersions } from './EarlierVersions'
import { RestorePanel } from './RestorePanel'

export function BackupPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const categories = useCategoryMap()
  const wallets = useWalletMap()
  const t = useT()
  const m = t.backup
  const today = useToday()
  const [from, setFrom] = useDefaulted(addDays(today, -29), params.get('from') ?? undefined)
  const [to, setTo] = useDefaulted(today, params.get('to') ?? undefined)
  const persisted = useLiveQuery(async () => (await navigator.storage?.persisted?.()) ?? false)
  const csvCount = useLiveQuery(() => db.transactions.where('date').between(from, to, true, true).count(), [from, to])

  const [csvError, setCsvError] = useState<string | null>(null)
  const goHome = () => navigate('/', { replace: true })

  const exportCsv = async () => {
    const problem = dateProblem(from, to)
    setCsvError(problem)
    if (problem) return
    const txs = await db.transactions.where('date').between(from, to, true, true).toArray()
    const csv = transactionsToCsv(txs, (id) => categories.get(id)?.name, (id) => wallets.get(id)?.name)
    downloadFile(m.csvFileName(from, to), csv, 'text/csv;charset=utf-8')
  }

  return (
    <>
      <AppHeader title={m.title} back />
      <main className="space-y-4 p-4">
        <p className="flex items-start gap-3 rounded-xl border border-border bg-surface-muted p-4 text-sm">
          <ShieldCheck className="size-5 shrink-0 text-accent" aria-hidden="true" />
          <span>
            {m.intro}
            {persisted === false && m.notPersisted}
          </span>
        </p>

        <section className="space-y-3 rounded-xl border border-border bg-surface p-4">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <DatabaseBackup className="size-5" aria-hidden="true" /> {m.backup}
          </h2>
          <BackupPanel />
        </section>

        <section className="space-y-3 rounded-xl border border-border bg-surface p-4">
          <h2 className="text-base font-semibold">{m.restoreTitle}</h2>
          <RestorePanel onRestored={goHome} />
        </section>

        <EarlierVersions onRestored={goHome} />

        <section className="space-y-3 rounded-xl border border-border bg-surface p-4">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <FileSpreadsheet className="size-5" aria-hidden="true" /> {m.csv}
          </h2>
          <p className="text-sm text-text-muted">{m.csvHint}</p>
          <div className="grid grid-cols-2 gap-3">
            <Field label={m.from}>
              <DateInput value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} className={inputClass} />
            </Field>
            <Field label={m.to}>
              <DateInput value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} className={inputClass} />
            </Field>
          </div>
          {csvError && <ErrorNote>{csvError}</ErrorNote>}
          <AsyncButton
            disabled={!csvCount}
            onClick={exportCsv}
            className="flex min-h-12 w-full items-center justify-center rounded-full border border-border font-semibold active:bg-surface-muted disabled:opacity-50"
          >
            {csvCount ? m.downloadCsv(csvCount) : m.noTxInRange}
          </AsyncButton>
        </section>
      </main>
    </>
  )
}
