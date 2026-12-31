import { FileText } from 'lucide-react'
import { useState } from 'react'
import { AsyncButton } from '../../components/AsyncButton'
import { downloadFile } from '../../components/download'
import { shareFile } from '../../components/share'
import { WarningNote } from '../../components/WarningNote'
import { markBackedUp } from '../../db/backup'
import { useT } from '../../i18n/useT'
import { formatDateTime } from '../../lib/dates'
import { downloadBackup, type PreparedBackup } from './backupFile'
import { MadeFile, SendButton } from './MadeFile'

/**
 * The backup of the error screen, without a password. Unlike on Backup & Ekspor there is nothing
 * live here, no toast and no link, because whatever failed may be in one of those. With a broken
 * row in it, it is an emergency copy and doesn't count (FR-9.1).
 */
export function EmergencyFile({ prepared, onClose }: { prepared: PreparedBackup; onClose: () => void }) {
  const { file, backup } = prepared
  const [said, setSaid] = useState<string | null>(null)
  const [toConfirm, setToConfirm] = useState(false)
  const t = useT()
  const m = t.backup

  const count = async (message: string) => {
    // The file has left the phone: that this can't be stored doesn't change it.
    if (!backup.unchecked) await markBackedUp(backup).catch((e) => console.error('Storing the last backup failed', e))
    setToConfirm(false)
    setSaid(message)
  }
  const download = async () => {
    if (backup.unchecked) {
      downloadFile(file.name, file, file.type)
      return setSaid(m.exportDownloaded)
    }
    await downloadBackup(prepared)
    setToConfirm(true)
    setSaid(m.checkDownload)
  }
  const share = async () => {
    const result = await shareFile(file)
    if (result === 'shared') return count(m.shared)
    if (result === 'refused') return download()
  }

  return (
    <MadeFile file={file} icon={FileText} detail={m.madeWithoutPassword(formatDateTime(backup.exportedAt))}>
      <WarningNote>{m.anyoneCanRead}</WarningNote>
      {backup.unchecked && <WarningNote>{t.error.brokenData}</WarningNote>}
      {said && <p role="status">{said}</p>}
      {toConfirm ? (
        <AsyncButton onClick={() => count(m.counted)} className="flex min-h-12 w-full items-center justify-center rounded-full bg-primary text-base font-semibold text-on-primary">
          {m.isSaved}
        </AsyncButton>
      ) : (
        !said && <SendButton file={file} onShare={share} onDownload={download} />
      )}
      <button type="button" onClick={onClose} className="min-h-12 w-full rounded-full border border-border font-semibold active:bg-surface-muted">
        {said && !toConfirm ? t.common.close : t.common.cancel}
      </button>
    </MadeFile>
  )
}
