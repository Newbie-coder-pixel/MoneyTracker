import { FileUp } from 'lucide-react'
import { useRef, useState } from 'react'
import { ErrorNote } from '../../components/ErrorNote'
import { HintedRadios } from '../../components/HintedRadios'
import { beginProgress } from '../../components/progress'
import { Spinner } from '../../components/Spinner'
import { useDelayed } from '../../components/useDelayed'
import type { RestoreMode } from '../../db/restore'
import { rich } from '../../i18n/rich'
import { useT } from '../../i18n/useT'
import { formatDateTime } from '../../lib/dates'
import { openBackupFile, readBackupFile, type FileContent } from './backupFile'
import { OpenPasswordForm } from './PasswordForms'
import { RestoreReview } from './RestoreReview'

/** Only a .json file can be restored. The other two can be picked as well, because a phone greys out the rest and nobody would learn why. */
const PICKABLE = '.json,application/json,.csv,text/csv,.pdf,application/pdf'

/** The picked file and its name. Another one takes its place, also while this one is being opened. */
type Picked = FileContent & { name: string }

/** Pick a backup file → its password if it has one (FR-9.7) → check it → choose how → compare and restore (FR-9.2). */
export function RestorePanel({ onRestored, allowMerge = true }: { onRestored: () => void; allowMerge?: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const [picked, setPicked] = useState<Picked | null>(null)
  const [mode, setMode] = useState<RestoreMode>('replace')
  // A big backup file takes a moment to read and check.
  const [reading, setReading] = useState(false)
  const readingSpinner = useDelayed(reading)
  const t = useT()
  const m = t.backup

  const pick = async (f: File | undefined) => {
    setPicked(null)
    if (!f) return
    setReading(true)
    const end = beginProgress()
    try {
      setPicked({ ...(await readBackupFile(f)), name: f.name })
    } catch {
      setPicked({ kind: 'error', error: m.unreadable, name: f.name })
    } finally {
      setReading(false)
      end()
    }
  }

  const open = async (locked: Picked & { kind: 'protected' }, password: string) => {
    const check = await openBackupFile(locked.content, password)
    const opened: Picked = { ...(check.ok ? { kind: 'backup', file: check.file } : { kind: 'error', error: check.error }), name: locked.name }
    setPicked((now) => (now === locked ? opened : now))
  }

  return (
    <div className="space-y-3">
      <input ref={input} type="file" accept={PICKABLE} className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} aria-label={m.pickFile} />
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
      {picked?.kind === 'error' && <ErrorNote>{picked.error}</ErrorNote>}
      {picked?.kind === 'protected' && (
        <div className="border-t border-border pt-4">
          <OpenPasswordForm fileName={picked.name} onOpen={(password) => open(picked, password)} />
        </div>
      )}
      {picked?.kind === 'backup' && (
        <div className="space-y-4 border-t border-border pt-4 text-sm">
          <p>{rich(m.backupDate, { date: <b>{formatDateTime(picked.file.exportedAt)}</b> })}</p>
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
          <RestoreReview key={mode} source={picked.file} mode={mode} onRestored={onRestored} />
        </div>
      )}
    </div>
  )
}
