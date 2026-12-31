import { BACKUP_APP_ID, backupMadeAt, BACKUP_TABLES, checkBackup, withoutDeviceSettings, type AppData, type BackupCheck, type BackupFile } from '../lib/backup'
import { db, SCHEMA_VERSION } from './schema'
import { setSetting } from './settings'

/** Every row of every table at one moment, without the settings that belong to this phone (the PIN too). */
export async function readAllData(): Promise<AppData> {
  const tables = await db.transaction('r', db.tables, () => Promise.all(BACKUP_TABLES.map((table) => db.table(table).toArray())))
  return withoutDeviceSettings(Object.fromEntries(BACKUP_TABLES.map((table, i) => [table, tables[i]])) as unknown as AppData)
}

const fileOfNow = async (): Promise<BackupFile> => ({ app: BACKUP_APP_ID, schemaVersion: SCHEMA_VERSION, exportedAt: new Date().toISOString(), data: await readAllData() })

/**
 * Full JSON backup of every table (FR-9.1), after the check of a restore, the way it will come
 * back from the file. With a broken row there is no file. It doesn't count as a backup until the
 * file is known to be saved (`markBackedUp`).
 */
export async function exportBackup(): Promise<BackupCheck> {
  return checkBackup(JSON.parse(JSON.stringify(await fileOfNow())), SCHEMA_VERSION)
}

/** This phone's data is safe in this file, so its last backup is from when the file was made (FR-9.4). An older download has nothing left to confirm. */
export async function markBackedUp(file: Partial<Pick<BackupFile, 'exportedAt' | 'unchecked'>>): Promise<void> {
  const madeAt = backupMadeAt(file)
  if (madeAt !== undefined) await setSetting('lastBackupAt', madeAt)
  await setSetting('unconfirmedBackup', undefined)
}

/** "Simpan apa adanya": an emergency copy, unchecked. It may not restore, so it doesn't count as a backup. */
export async function exportAsIs(): Promise<BackupFile> {
  return { ...(await fileOfNow()), unchecked: true }
}
