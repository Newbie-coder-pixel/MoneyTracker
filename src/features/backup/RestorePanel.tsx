import { FileUp } from 'lucide-react'
import { useRef, useState } from 'react'
import { showToast } from '../../components/toast'
import { restoreBackup } from '../../db/backup'
import { checkBudgets, retranslateBudgetReminders } from '../../db/budgets'
import { processRecurring } from '../../db/recurring'
import { SCHEMA_VERSION } from '../../db/schema'
import { syncSeedNames } from '../../db/seed'
import { checkBackup, type BackupFile, type BackupTable } from '../../lib/backup'
import { formatDateTime, todayKey } from '../../lib/dates'
import { syncPushOnOpen } from '../../pwa/push'
import { refreshReminders } from '../reminders/refresh'
import { rich } from '../../i18n/rich'
import { useT } from '../../i18n/useT'

/** The tables summarised before a restore, in this order; their words are in `backup.counts`. */
const SHOWN = ['transactions', 'wallets', 'categories', 'budgets', 'recurring'] as const

/** Pick a backup file → validate → summary → choose mode → restore (FR-9.2). */
export function RestorePanel({ onRestored, allowMerge = true }: { onRestored: () => void; allowMerge?: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<{ backup: BackupFile; counts: Record<BackupTable, number> } | null>(null)
  const [mode, setMode] = useState<'replace' | 'merge'>('replace')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const t = useT()
  const m = t.backup

  const pick = async (f: File | undefined) => {
    setError(null)
    setFile(null)
    if (!f) return
    try {
      const check = checkBackup(JSON.parse(await f.text()), SCHEMA_VERSION)
      if (check.ok) setFile({ backup: check.file, counts: check.counts })
      else setError(check.error)
    } catch {
      setError(m.unreadable)
    }
  }

  const restore = async () => {
    if (!file) return
    setBusy(true)
    try {
      await restoreBackup(file.backup, mode)
      // A backup from a device in another language: default names and texts follow this one.
      await syncSeedNames().catch((e) => console.error('Renaming defaults failed', e))
      await processRecurring()
      await checkBudgets([todayKey()])
      await refreshReminders()
      await retranslateBudgetReminders().catch((e) => console.error('Retranslating reminders failed', e))
      // The restored data has new due dates; re-sync this device's push registration (FR-8.11).
      void syncPushOnOpen()
      showToast(m.restored)
      onRestored()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3">
      <input ref={input} type="file" accept=".json,application/json" className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} aria-label={m.pickFile} />
      <button type="button" onClick={() => input.current?.click()} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-border font-semibold">
        <FileUp className="size-5" aria-hidden="true" /> {m.pickFile}
      </button>
      {error && (
        <p role="alert" className="rounded-xl border border-expense/30 bg-expense-soft px-4 py-3 text-sm text-expense">
          {error}
        </p>
      )}
      {file && (
        <div className="space-y-3 rounded-xl border border-border bg-surface-muted p-4 text-sm">
          <p>
            {rich(m.backupDate, { date: <b>{formatDateTime(file.backup.exportedAt)}</b> })}
          </p>
          <ul className="grid grid-cols-2 gap-1 text-text-muted">
            {SHOWN.map((table) => (
              <li key={table}>
                <b className="text-text">{file.counts[table]}</b> {m.counts[table](file.counts[table])}
              </li>
            ))}
          </ul>
          {allowMerge && (
            <fieldset className="space-y-2">
              <legend className="font-medium">{m.howToRestore}</legend>
              {(
                [
                  ['replace', m.replace, m.replaceHint],
                  ['merge', m.merge, m.mergeHint],
                ] as const
              ).map(([value, label, hint]) => (
                <label key={value} className="flex items-start gap-2">
                  <input type="radio" name="restore-mode" checked={mode === value} onChange={() => setMode(value)} className="mt-1 size-5 accent-primary" />
                  <span>
                    <span className="block font-semibold">{label}</span>
                    <span className="block text-xs text-text-muted">{hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          <button type="button" disabled={busy} onClick={() => void restore()} className="min-h-12 w-full rounded-full bg-primary font-semibold text-on-primary disabled:opacity-60">
            {mode === 'replace' ? m.replaceButton : m.mergeButton}
          </button>
        </div>
      )}
    </div>
  )
}
