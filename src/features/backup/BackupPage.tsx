import { useLiveQuery } from 'dexie-react-hooks'
import { DatabaseBackup, FileSpreadsheet, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { AppHeader } from '../../components/AppHeader'
import { AsyncButton } from '../../components/AsyncButton'
import { downloadFile } from '../../components/download'
import { Field, inputClass } from '../../components/Pickers'
import { showToast } from '../../components/toast'
import { exportAsIs, exportBackup } from '../../db/backup'
import { useCategoryMap, useWalletMap } from '../../db/hooks'
import { db } from '../../db/schema'
import { useSettings } from '../../db/settings'
import { useDefaulted, useToday } from '../../hooks/useToday'
import { backupFileName, type BackupFile, type BrokenRow } from '../../lib/backup'
import { transactionsToCsv } from '../../lib/csv'
import { addDays, formatDateTime } from '../../lib/dates'
import { useT } from '../../i18n/useT'
import { brokenRowLabel, brokenRowPath } from './brokenRow'
import { EarlierVersions } from './EarlierVersions'
import { RestorePanel } from './RestorePanel'

/** Found while backing up: a row that would make the file useless, and where it can be corrected. */
type Broken = BrokenRow & { path?: string }

const download = (file: BackupFile) => downloadFile(backupFileName(file), JSON.stringify(file), 'application/json')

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

  const [broken, setBroken] = useState<Broken>()
  const goHome = () => navigate('/', { replace: true })

  const backup = async () => {
    const check = await exportBackup()
    if (!check.ok) return setBroken(check.broken && { ...check.broken, path: await brokenRowPath(check.broken) })
    setBroken(undefined)
    download(check.file)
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
          {broken && <BrokenRowNote broken={broken} />}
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

/** Why there is no backup file: which data is broken and how to correct it, or else an emergency copy (FR-9.1). */
function BrokenRowNote({ broken }: { broken: Broken }) {
  const m = useT().backup
  const { path } = broken

  const saveAsIs = async () => {
    download(await exportAsIs())
    showToast(m.asIsDownloaded, { duration: 5000, tone: 'warning' })
  }

  return (
    <div role="alert" className="space-y-3 rounded-xl border border-expense/30 bg-expense-soft p-4 text-sm">
      <p className="font-semibold text-expense">{m.brokenTitle}</p>
      <p>{m.brokenIntro}</p>
      <div className="rounded-lg border border-border bg-surface p-3">
        <p className="label-caps">{m.tables[broken.table]}</p>
        <p className="mt-1 font-semibold break-words">{brokenRowLabel(broken)}</p>
        <p>{m.problem(m.fields[broken.field])}</p>
      </div>
      <p>
        {m.fixes[broken.table]} {path && m.thenBackup}
      </p>
      {path && (
        <Link to={path} className="flex min-h-12 items-center justify-center rounded-full bg-primary font-semibold text-on-primary">
          {m.openToFix}
        </Link>
      )}
      <div className="space-y-2 border-t border-expense/30 pt-3">
        <p className="text-xs">{m.asIsHint}</p>
        <AsyncButton onClick={saveAsIs} className="flex min-h-12 w-full items-center justify-center rounded-full border border-border bg-surface font-semibold">
          {m.asIs}
        </AsyncButton>
      </div>
    </div>
  )
}
