import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronDown, History } from 'lucide-react'
import { useState } from 'react'
import { ErrorNote } from '../../components/ErrorNote'
import { useAsyncAction } from '../../components/useAsyncAction'
import type { RestoreSource } from '../../db/restore'
import { listSnapshots, loadSnapshot, SNAPSHOTS_KEPT, type Snapshot } from '../../db/snapshots'
import { useMoney } from '../../hooks/useMoney'
import { useT } from '../../i18n/useT'
import { formatDateTime } from '../../lib/dates'
import { RestoreReview } from './RestoreReview'
import { balanceText } from './texts'

/** "Pulihkan versi sebelumnya": this phone's data from before the last restores and wipes (FR-9.6). */
export function EarlierVersions({ onRestored, hideEmpty = false }: { onRestored: () => void; hideEmpty?: boolean }) {
  // Backing up and restoring a file still have to work when this list can't be read.
  const versions = useLiveQuery(() =>
    listSnapshots().catch((e): Snapshot[] => {
      console.error('Reading earlier versions failed', e)
      return []
    }),
  )
  const [open, setOpen] = useState<RestoreSource | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { run } = useAsyncAction()
  const m = useT().backup
  const money = useMoney()

  if (!versions || (hideEmpty && !versions.length)) return null

  const toggle = async (id: number) => {
    setError(null)
    if (open?.snapshotId === id) return setOpen(null)
    try {
      setOpen({ data: await loadSnapshot(id), snapshotId: id })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <section className="space-y-3 rounded-xl border border-border bg-surface p-4">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <History className="size-5" aria-hidden="true" /> {m.versionsTitle}
      </h2>
      <p className="text-sm text-text-muted">
        {m.versionsHint(SNAPSHOTS_KEPT)} {m.versionsWarning}
      </p>
      {error && <ErrorNote>{error}</ErrorNote>}
      {versions.length === 0 && <p className="text-sm font-medium">{m.noVersions}</p>}
      {versions.length > 0 && (
        <ul className="divide-y divide-border border-t border-border">
          {versions.map(({ id, takenAt, before, transactions, balance }) => (
            <li key={id}>
              <button type="button" aria-expanded={open?.snapshotId === id} onClick={() => void run(() => toggle(id))} className="flex min-h-14 w-full items-center gap-3 py-3 text-left">
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{formatDateTime(takenAt)}</span>
                  <span className="block text-xs text-text-muted">{m.versionBefore[before]}</span>
                  <span className="block text-xs text-text-muted">{m.versionSummary(transactions, balanceText(balance, money))}</span>
                </span>
                <ChevronDown className={`size-5 shrink-0 text-text-muted ${open?.snapshotId === id ? 'rotate-180' : ''}`} aria-hidden="true" />
              </button>
              {open?.snapshotId === id && (
                <div className="pt-1 pb-4">
                  <RestoreReview source={open} mode="version" onRestored={onRestored} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
