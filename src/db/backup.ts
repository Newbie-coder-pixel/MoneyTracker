import { BACKUP_APP_ID, BACKUP_TABLES, checkBackup, withoutDeviceSettings, type AppData, type BackupCheck, type BackupFile } from '../lib/backup'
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
 * back from the file. With a broken row there is no file, and the backup reminder stays as it was.
 */
export async function exportBackup(): Promise<BackupCheck> {
  const check = checkBackup(JSON.parse(JSON.stringify(await fileOfNow())), SCHEMA_VERSION)
  if (check.ok) await setSetting('lastBackupAt', Date.now())
  return check
}

/** "Simpan apa adanya": an emergency copy, unchecked. It may not restore, so it doesn't count as a backup. */
export async function exportAsIs(): Promise<BackupFile> {
  return { ...(await fileOfNow()), unchecked: true }
}
