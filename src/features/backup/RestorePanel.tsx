import { FileUp } from 'lucide-react'
import { useRef, useState } from 'react'
import { ErrorNote } from '../../components/ErrorNote'
import { HintedRadios } from '../../components/HintedRadios'
import { beginProgress } from '../../components/progress'
import { Spinner } from '../../components/Spinner'
import { useDelayed } from '../../components/useDelayed'
import type { RestoreMode } from '../../db/restore'
import { SCHEMA_VERSION } from '../../db/schema'
import { rich } from '../../i18n/rich'
import { useT } from '../../i18n/useT'
import { checkBackup, type BackupFile } from '../../lib/backup'
import { formatDateTime } from '../../lib/dates'
import { RestoreReview } from './RestoreReview'

/** Pick a backup file → check it → choose how → compare and restore (FR-9.2). */
export function RestorePanel({ onRestored, allowMerge = true }: { onRestored: () => void; allowMerge?: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<BackupFile | null>(null)
  const [mode, setMode] = useState<RestoreMode>('replace')
  const [error, setError] = useState<string | null>(null)
  // A big backup file takes a moment to read and check.
  const [reading, setReading] = useState(false)
  const readingSpinner = useDelayed(reading)
  const t = useT()
  const m = t.backup

  const pick = async (f: File | undefined) => {
    setError(null)
    setFile(null)
    if (!f) return
    setReading(true)
    const end = beginProgress()
    try {
      const check = checkBackup(JSON.parse(await f.text()), SCHEMA_VERSION)
      if (check.ok) setFile(check.file)
      else setError(check.error)
    } catch {
      setError(m.unreadable)
    } finally {
      setReading(false)
      end()
    }
  }

  return (
    <div className="space-y-3">
      <input ref={input} type="file" accept=".json,application/json" className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} aria-label={m.pickFile} />
      <button
        type="button"
        disabled={reading}
        aria-busy={reading || undefined}
        onClick={() => input.current?.click()}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-border font-semibold disabled:opacity-60"
      >
        {readingSpinner ? <Spinner /> : <FileUp className="size-5" aria-hidden="true" />} {m.pickFile}
      </button>
      <p className="text-xs text-text-muted">{m.pinHint}</p>
      {error && <ErrorNote>{error}</ErrorNote>}
      {file && (
        <div className="space-y-4 border-t border-border pt-4 text-sm">
          <p>{rich(m.backupDate, { date: <b>{formatDateTime(file.exportedAt)}</b> })}</p>
          {allowMerge && (
            <HintedRadios
              legend={m.howToRestore}
              value={mode}
              onChange={setMode}
              options={[
                ['replace', m.replace, m.replaceHint],
                ['merge', m.merge, m.mergeHint],
              ]}
            />
          )}
          <RestoreReview key={mode} source={file} mode={mode} onRestored={onRestored} />
        </div>
      )}
    </div>
  )
}
