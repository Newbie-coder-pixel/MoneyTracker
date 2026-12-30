import { useLiveQuery } from 'dexie-react-hooks'
import { DatabaseBackup, FileSpreadsheet, ShieldCheck } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router'
import { AppHeader } from '../../components/AppHeader'
import { AsyncButton } from '../../components/AsyncButton'
import { downloadFile } from '../../components/download'
import { Field, inputClass } from '../../components/Pickers'
import { showToast } from '../../components/toast'
import { exportBackup } from '../../db/backup'
import { useCategoryMap, useWalletMap } from '../../db/hooks'
import { db } from '../../db/schema'
import { useSettings } from '../../db/settings'
import { useDefaulted, useToday } from '../../hooks/useToday'
import { backupFileName } from '../../lib/backup'
import { transactionsToCsv } from '../../lib/csv'
import { addDays, formatDateTime } from '../../lib/dates'
import { useT } from '../../i18n/useT'
import { RestorePanel } from './RestorePanel'

export function BackupPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const settings = useSettings()
  const categories = useCategoryMap()
  const wallets = useWalletMap()
  const t = useT()
  const m = t.backup
  const today = useToday()
  const [from, setFrom] = useDefaulted(addDays(today, -29), params.get('from') ?? undefined)
  const [to, setTo] = useDefaulted(today, params.get('to') ?? undefined)
  const persisted = useLiveQuery(async () => (await navigator.storage?.persisted?.()) ?? false)
  const csvCount = useLiveQuery(() => db.transactions.where('date').between(from, to, true, true).count(), [from, to])

  const backup = async () => {
    const file = await exportBackup()
    downloadFile(backupFileName(), JSON.stringify(file), 'application/json')
    showToast(m.downloaded, { duration: 5000 })
  }

  const exportCsv = async () => {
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
          <p className="text-sm text-text-muted">
            {settings?.lastBackupAt ? m.last(formatDateTime(settings.lastBackupAt)) : m.never}
          </p>
          <AsyncButton onClick={backup} className="flex min-h-12 w-full items-center justify-center rounded-full bg-primary font-semibold text-on-primary">
            {m.backupNow}
          </AsyncButton>
        </section>

        <section className="space-y-3 rounded-xl border border-border bg-surface p-4">
          <h2 className="text-base font-semibold">{m.restoreTitle}</h2>
          <RestorePanel onRestored={() => navigate('/', { replace: true })} />
        </section>

        <section className="space-y-3 rounded-xl border border-border bg-surface p-4">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <FileSpreadsheet className="size-5" aria-hidden="true" /> {m.csv}
          </h2>
          <p className="text-sm text-text-muted">{m.csvHint}</p>
          <div className="grid grid-cols-2 gap-3">
            <Field label={m.from}>
              <input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} className={inputClass} />
            </Field>
            <Field label={m.to}>
              <input type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} className={inputClass} />
            </Field>
          </div>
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
