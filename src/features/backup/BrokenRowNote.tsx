import { Link } from 'react-router'
import { AsyncButton } from '../../components/AsyncButton'
import { downloadFile } from '../../components/download'
import { showToast } from '../../components/toast'
import { exportAsIs } from '../../db/backup'
import { useMoney } from '../../hooks/useMoney'
import { useT } from '../../i18n/useT'
import { backupFileName, type BrokenRow } from '../../lib/backup'
import { brokenRowLabel } from './brokenRow'

/** Found while backing up: a row that would make the file useless, and where it can be corrected. */
export type Broken = BrokenRow & { path?: string }

/** Why there is no backup file: which data is broken and how to correct it, or else an emergency copy (FR-9.1). */
export function BrokenRowNote({ broken }: { broken: Broken }) {
  const m = useT().backup
  const money = useMoney()
  const { path } = broken

  const saveAsIs = async () => {
    const file = await exportAsIs()
    downloadFile(backupFileName(file), JSON.stringify(file), 'application/json')
    showToast(m.asIsDownloaded, { duration: 5000, tone: 'warning' })
  }

  return (
    <div role="alert" className="space-y-3 rounded-xl border border-expense/30 bg-expense-soft p-4 text-sm">
      <p className="font-semibold text-expense">{m.brokenTitle}</p>
      <p>{m.brokenIntro}</p>
      <div className="rounded-lg border border-border bg-surface p-3">
        <p className="label-caps">{m.tables[broken.table]}</p>
        <p className="mt-1 font-semibold break-words">{brokenRowLabel(broken, money)}</p>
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
