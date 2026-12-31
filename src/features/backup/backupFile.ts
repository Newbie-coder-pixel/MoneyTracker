import { downloadFile } from '../../components/download'
import { exportAsIs, exportBackup } from '../../db/backup'
import { SCHEMA_VERSION } from '../../db/schema'
import { getSettings, setSetting } from '../../db/settings'
import { allMessages, t } from '../../i18n'
import { backupFileName, checkBackup, type BackupCheck, type BackupFile } from '../../lib/backup'
import { checkProtected, openProtected, protectBackup, type ProtectedContent } from '../../lib/protectedBackup'

/** A backup file that is ready to leave the phone. */
export interface PreparedBackup {
  file: File
  /** What is in it, to tell whether the data has changed since. */
  backup: BackupFile
  isProtected: boolean
}

/** What a picked file turned out to be. A protected one needs its password before anything can be checked. */
export type FileContent = { kind: 'backup'; file: BackupFile } | { kind: 'protected'; content: ProtectedContent } | { kind: 'error'; error: string }

/** Why a file that is no backup at all can't be restored. The app makes other files too, which look like one in a list of downloads. */
function whyNoBackup(text: string, { name = '', type }: Blob & { name?: string }): string {
  const m = t().backup
  if (text.startsWith('%PDF-')) return m.pdfNotBackup
  const isTable = type === 'text/csv' || /\.csv$/i.test(name) || allMessages().some(({ csv }) => text.startsWith(csv.header.join(';')))
  return isTable ? m.csvNotBackup : m.unreadable
}

export async function readBackupFile(file: Blob & { name?: string }): Promise<FileContent> {
  const text = await file.text()
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return { kind: 'error', error: whyNoBackup(text, file) }
  }
  const locked = checkProtected(json)
  if (locked) return locked.ok ? { kind: 'protected', content: locked.content } : { kind: 'error', error: locked.error }
  const check = checkBackup(json, SCHEMA_VERSION)
  return check.ok ? { kind: 'backup', file: check.file } : { kind: 'error', error: check.error }
}

/** Opens a protected file, and checks what is inside like any other backup. Rejects with a CannotOpenError. */
export async function openBackupFile(content: ProtectedContent, password: string): Promise<BackupCheck> {
  return checkBackup(await openProtected(content, password), SCHEMA_VERSION)
}

/** Whether this password opens a protected file, tried the way a restore does it. Changes nothing. */
export async function opensWith(file: Blob, password: string): Promise<boolean> {
  const read = await readBackupFile(file)
  if (read.kind !== 'protected') return false
  return openBackupFile(read.content, password).then((check) => check.ok, () => false)
}

/**
 * Makes the file of a backup that was checked (FR-9.1), with a password unless it is null
 * (FR-9.7). Such a file is opened again right away, the way a restore does it: that it can't be
 * opened would otherwise only show once it is needed. It is written on several lines, because
 * its note has to be readable in any app that shows it as text.
 */
export async function prepareBackup(backup: BackupFile, fileName: string, password: string | null): Promise<PreparedBackup> {
  const text = password === null ? JSON.stringify(backup) : JSON.stringify(await protectBackup(backup, password), null, 2)
  const file = new File([text], fileName, { type: 'application/json' })
  if (password !== null) {
    const again = await readBackupFile(file)
    if (again.kind !== 'protected' || !(await openBackupFile(again.content, password)).ok) throw new Error('The file does not have a good backup in it')
  }
  return { file, backup, isProtected: password !== null }
}

/** For the error screen (PRD §5.3): a backup without a password, or with a broken row the data as it is. */
export async function makeEmergencyBackup(): Promise<PreparedBackup> {
  const check = await exportBackup()
  const backup = check.ok ? check.file : await exportAsIs()
  const { lastBackupAt, unconfirmedBackup } = await getSettings()
  return prepareBackup(backup, backupFileName(backup, lastBackupAt, unconfirmedBackup), null)
}

/**
 * Downloads the file, after storing that there is one to confirm (FR-9.4). In that order, because
 * the app may be left or closed as soon as the download starts, which drops what isn't stored yet.
 * When it can't be stored, as on a phone that is full, the file still matters more.
 */
export async function downloadBackup({ file, backup }: PreparedBackup): Promise<void> {
  try {
    await setSetting('unconfirmedBackup', backup.exportedAt)
  } catch (e) {
    console.error('Storing that there is a file to confirm failed', e)
  }
  downloadFile(file.name, file, file.type)
}
