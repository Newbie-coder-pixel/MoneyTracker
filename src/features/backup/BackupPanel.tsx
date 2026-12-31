import { useLiveQuery } from 'dexie-react-hooks'
import { FileLock, FileText } from 'lucide-react'
import { useMemo, useState } from 'react'
import { AsyncButton } from '../../components/AsyncButton'
import { ErrorNote } from '../../components/ErrorNote'
import { shareFile } from '../../components/share'
import { showToast } from '../../components/toast'
import { WarningNote } from '../../components/WarningNote'
import { exportBackup, markBackedUp, readAllData } from '../../db/backup'
import { setSetting, useSettings } from '../../db/settings'
import { useT } from '../../i18n/useT'
import { backupFileName, isOutdated, type BackupFile, type BrokenRow } from '../../lib/backup'
import { formatDateTime } from '../../lib/dates'
import { downloadBackup, prepareBackup, type PreparedBackup } from './backupFile'
import { brokenRowPath } from './brokenRow'
import { BrokenRowNote, type Broken } from './BrokenRowNote'
import { MadeFile, SendButton } from './MadeFile'
import { forgetPassword } from './newPassword'
import { NewPasswordForm, TryFile } from './PasswordForms'

type Step = { name: 'start'; broken?: Broken } | { name: 'password'; backup: BackupFile; fileName: string } | { name: 'ready'; prepared: PreparedBackup }

/**
 * A backup in three steps (FR-9.1, FR-9.7): check the data, make the file with or without a
 * password, then share it. The file is made before there is a "Bagikan" button, because a browser
 * only opens the share menu right after a tap and making the file takes longer than that.
 */
export function BackupPanel() {
  const settings = useSettings()
  const [step, setStep] = useState<Step>({ name: 'start' })
  const [error, setError] = useState<string | null>(null)
  const m = useT().backup

  const stop = async (broken: BrokenRow | undefined) => setStep({ name: 'start', broken: broken && { ...broken, path: await brokenRowPath(broken) } })

  const askPassword = async () => {
    setError(null)
    // Broken data comes to light now, not after thinking of a password.
    const check = await exportBackup()
    if (!check.ok) return stop(check.broken)
    // The file has its name from now on too: it is of the moment the data was read, however long the password takes.
    setStep({ name: 'password', backup: check.file, fileName: backupFileName(check.file, settings?.lastBackupAt, settings?.unconfirmedBackup) })
  }

  const prepare = async (backup: BackupFile, fileName: string, password: string | null) => {
    setError(null)
    try {
      setStep({ name: 'ready', prepared: await prepareBackup(backup, fileName, password) })
    } catch (e) {
      console.error('Making the backup file failed', e)
      setError(m.notPrepared)
    }
  }

  return (
    <>
      <p className="text-sm text-text-muted">{settings?.lastBackupAt ? m.last(formatDateTime(settings.lastBackupAt)) : m.never}</p>
      {step.name === 'start' && (
        <>
          {settings?.unconfirmedBackup && <UnconfirmedFile exportedAt={settings.unconfirmedBackup} />}
          <AsyncButton onClick={askPassword} className="flex min-h-12 w-full items-center justify-center rounded-full bg-primary font-semibold text-on-primary">
            {m.backupNow}
          </AsyncButton>
          {step.broken && <BrokenRowNote broken={step.broken} />}
        </>
      )}
      {step.name === 'password' && <NewPasswordForm onChoose={(password) => prepare(step.backup, step.fileName, password)} onCancel={() => setStep({ name: 'start' })} />}
      {step.name === 'ready' && <ReadyFile prepared={step.prepared} onDone={() => setStep({ name: 'start' })} onMakeNew={askPassword} />}
      {error && <ErrorNote>{error}</ErrorNote>}
    </>
  )
}

const counted = async (backup: Pick<BackupFile, 'exportedAt'>, message: string) => {
  await markBackedUp(backup)
  showToast(message, { duration: 5000 })
}

/** A file that was downloaded before the app was closed or this screen was left: it can still be confirmed. */
function UnconfirmedFile({ exportedAt }: { exportedAt: string }) {
  const m = useT().backup
  return (
    <div className="space-y-3 rounded-xl border border-border bg-surface-muted p-3 text-sm">
      <p>{m.unconfirmed(formatDateTime(exportedAt))}</p>
      <AsyncButton onClick={() => counted({ exportedAt }, m.counted)} className="flex min-h-12 w-full items-center justify-center rounded-full border border-border bg-surface font-semibold active:bg-surface-muted">
        {m.isSaved}
      </AsyncButton>
    </div>
  )
}

/** Shares the file, or downloads it where a browser doesn't share it. It counts once it is shared, or once the user says it is saved (FR-9.4). */
function ReadyFile({ prepared, onDone, onMakeNew }: { prepared: PreparedBackup; onDone: () => void; onMakeNew: () => Promise<void> }) {
  const { file, backup, isProtected } = prepared
  const [refused, setRefused] = useState(false)
  const [downloaded, setDownloaded] = useState(false)
  const data = useLiveQuery(readAllData)
  const outdated = useMemo(() => !!data && isOutdated(backup, data), [backup, data])
  const t = useT()
  const m = t.backup

  const count = async (message: string) => {
    forgetPassword()
    await counted(backup, message)
    onDone()
  }
  const download = async () => {
    await downloadBackup(prepared)
    forgetPassword()
    setDownloaded(true)
  }
  const cancel = async () => {
    if (downloaded) await setSetting('unconfirmedBackup', undefined)
    onDone()
  }
  const share = async () => {
    const result = await shareFile(file)
    if (result === 'shared') return count(m.shared)
    if (result === 'cancelled') return
    setRefused(true)
    await download()
  }

  return (
    <MadeFile file={file} icon={isProtected ? FileLock : FileText} detail={(isProtected ? m.madeWithPassword : m.madeWithoutPassword)(formatDateTime(backup.exportedAt))}>
      {isProtected && (
        <>
          <p>{m.lockedFile}</p>
          <TryFile file={file} />
        </>
      )}
      {outdated && (
        <>
          <WarningNote>{m.olderThanData}</WarningNote>
          <AsyncButton onClick={onMakeNew} className="flex min-h-12 w-full items-center justify-center rounded-full border border-border font-semibold active:bg-surface-muted">
            {m.makeNew}
          </AsyncButton>
        </>
      )}
      {downloaded ? (
        <>
          <p>
            {refused && m.shareRefused} {m.checkDownload}
          </p>
          <AsyncButton onClick={() => count(m.counted)} className="flex min-h-12 w-full items-center justify-center rounded-full bg-primary text-base font-semibold text-on-primary">
            {m.isSaved}
          </AsyncButton>
        </>
      ) : (
        <>
          {!isProtected && <WarningNote>{m.anyoneCanRead}</WarningNote>}
          <SendButton file={file} onShare={share} onDownload={download} />
        </>
      )}
      <div className={downloaded ? 'grid grid-cols-[auto_1fr] gap-2' : 'grid'}>
        <button type="button" onClick={() => void cancel()} className="min-h-12 rounded-full border border-border px-5 font-semibold active:bg-surface-muted">
          {t.common.cancel}
        </button>
        {downloaded && (
          <button type="button" onClick={() => void download()} className="min-h-12 rounded-full border border-border px-3 font-semibold active:bg-surface-muted">
            {m.downloadAgain}
          </button>
        )}
      </div>
    </MadeFile>
  )
}
