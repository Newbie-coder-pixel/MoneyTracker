import { DatabaseBackup, EyeOff } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { HintedRadios } from '../../components/HintedRadios'
import { useMoney } from '../../hooks/useMoney'
import { useT } from '../../i18n/useT'
import { BackupPanel } from './BackupPanel'
import type { ExportKind } from './exportFile'
import { readExportPath, type ExportChoice } from './exportLink'
import { ExportPanel } from './ExportPanel'

type Kind = 'json' | ExportKind
const KINDS: Kind[] = ['json', 'csv', 'pdf']

/** "Simpan data": a backup of everything (FR-9.1), or transactions as a table (FR-9.3) or a report (FR-9.8). */
export function SaveDataCard() {
  const [params] = useSearchParams()
  const [link] = useState(() => readExportPath(params))
  const [kind, setKind] = useState<Kind>(link ? 'csv' : 'json')
  const [choice, setChoice] = useState<ExportChoice>(link?.choice ?? { period: 'current' })
  const { hidden } = useMoney()
  const m = useT().backup
  return (
    <section className="space-y-4 rounded-xl border border-border bg-surface p-4">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <DatabaseBackup className="size-5" aria-hidden="true" /> {m.saveData}
      </h2>
      <HintedRadios legend={m.fileKind} value={kind} onChange={setKind} options={KINDS.map((option) => [option, m.kinds[option], m.kindHints[option]] as const)} />
      {hidden && (
        <p className="flex items-start gap-2 text-sm text-text-muted">
          <EyeOff className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> {m.amountsInFile}
        </p>
      )}
      {/* It stays, only out of sight: a password may be half typed, or a file made. */}
      <div hidden={kind !== 'json'} className="space-y-3">
        <BackupPanel />
      </div>
      {kind !== 'json' && <ExportPanel kind={kind} choice={choice} onChange={setChoice} narrowed={link?.narrowed ?? []} />}
    </section>
  )
}
