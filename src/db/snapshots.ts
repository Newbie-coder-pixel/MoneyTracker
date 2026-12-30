import Dexie, { type EntityTable, type Table } from 'dexie'
import { t } from '../i18n'
import type { AppData } from '../lib/backup'
import { todayKey } from '../lib/dates'
import { totalsOf } from '../lib/totals'
import { readAllData } from './backup'
import { PREMIGRATION_DB } from './migrationBackup'
import { db, SCHEMA_VERSION } from './schema'
import { getSettings, setSetting } from './settings'

/** How many earlier versions stay on the phone. */
export const SNAPSHOTS_KEPT = 3

/** What was about to happen: a restore from a file, going back to an earlier version, or "Hapus semua data". */
export type SnapshotReason = 'replace' | 'merge' | 'version' | 'delete'

export interface Snapshot {
  id: number
  takenAt: number
  before: SnapshotReason
  /** For a later app that stores rows in another way. */
  schemaVersion: number
  transactions: number
  /** Total balance at that moment; NaN when a broken row couldn't be added up. */
  balance: number
  /**
   * The change went through, so this data isn't on the phone itself any more. Marked here too, so
   * the earlier versions are still known as good ones if the app ever loses its own database.
   */
  replaced: boolean
}

interface SnapshotContent {
  id: number
  data: AppData
}

// Apart from the app's own database, so a restore or a wipe can't touch it. The contents are
// a table of their own: the list doesn't have to load them.
class SnapshotDB extends Dexie {
  snapshots!: EntityTable<Snapshot, 'id'>
  contents!: Table<SnapshotContent, number>

  constructor() {
    super('money-tracker-snapshots')
    this.version(1).stores({ snapshots: '++id', contents: 'id' })
  }
}

export const snapshotDb = new SnapshotDB()

/** The data couldn't be saved first, so nothing was changed. */
export class SnapshotError extends Error {
  constructor(cause: unknown) {
    super(t().backup.snapshotFailed, { cause })
  }
}

/** The data on this phone isn't what the user agreed to replace any more. Nothing was changed. */
export class DataChangedError extends Error {
  constructor() {
    super(t().backup.dataChanged)
  }
}

/** An exact copy of this phone's data, whatever state it is in. It is not a backup: `lastBackupAt` stays as it is. */
async function takeSnapshot(before: SnapshotReason): Promise<SnapshotContent> {
  const data = await readAllData()
  const { transactions, balance } = totalsOf(data, todayKey())
  return snapshotDb.transaction('rw', snapshotDb.tables, async () => {
    const id = await snapshotDb.snapshots.add({ takenAt: Date.now(), before, schemaVersion: SCHEMA_VERSION, transactions, balance, replaced: false })
    await snapshotDb.contents.add({ id, data })
    return { id, data }
  })
}

/**
 * Keeps the newest snapshots of changes that went through, and always the one being restored.
 * Any other is from a try that failed or was cut off: the phone still has that data itself, so
 * it must not push an earlier version out.
 */
async function tidy(restoring: number | undefined): Promise<void> {
  const { lastSnapshotId } = await getSettings()
  await snapshotDb.transaction('rw', snapshotDb.tables, async () => {
    for (const id of [lastSnapshotId, restoring]) if (id !== undefined) await snapshotDb.snapshots.update(id, { replaced: true })
    const newestFirst = await listSnapshots()
    const kept = [...newestFirst.filter((s) => s.id === restoring), ...newestFirst.filter((s) => s.replaced && s.id !== restoring)].slice(0, SNAPSHOTS_KEPT)
    const rest = newestFirst.filter((s) => !kept.includes(s)).map((s) => s.id)
    await snapshotDb.snapshots.bulkDelete(rest)
    await snapshotDb.contents.bulkDelete(rest)
  })
}

/** One restore or wipe at a time, also when the app is open in two tabs. */
export async function oneAtATime(work: () => Promise<void>): Promise<void> {
  await (globalThis.navigator?.locks ? navigator.locks.request('money-tracker-restore', work) : work())
}

/** Reminders are rebuilt from the rest every few minutes, so they don't count. */
const sameData = (a: AppData, b: AppData) => JSON.stringify({ ...a, reminders: [] }) === JSON.stringify({ ...b, reminders: [] })

/**
 * Saves a snapshot, then runs `change` on the phone's data: a restore or a wipe, all of it or
 * nothing. The snapshot is saved before the transaction of the change starts, because waiting
 * for another database inside it could end it early. Its number is stored in that transaction
 * (`lastSnapshotId`), so after a crash the next run knows whether the change went through.
 *
 * Rejects with a SnapshotError when the snapshot can't be saved, and with a DataChangedError
 * when something else changed the data after it, as that would be lost for good.
 */
export function changeWithSnapshot(before: SnapshotReason, change: (phone: AppData) => Promise<void>, restoring?: number): Promise<void> {
  return oneAtATime(async () => {
    try {
      const saved = await tidy(restoring)
        .then(() => takeSnapshot(before))
        .catch((e) => {
          throw new SnapshotError(e)
        })
      await db.transaction('rw', db.tables, async () => {
        const phone = await readAllData()
        if (!sameData(phone, saved.data)) throw new DataChangedError()
        await change(phone)
        await setSetting('lastSnapshotId', saved.id)
      })
    } finally {
      // The change itself is over: tidying up must not make a finished one look failed.
      await tidy(restoring).catch((e) => console.error('Tidying snapshots failed', e))
    }
  })
}

/** Newest first. */
export async function listSnapshots(): Promise<Snapshot[]> {
  return (await snapshotDb.snapshots.toArray()).reverse()
}

export async function loadSnapshot(id: number): Promise<AppData> {
  const content = await snapshotDb.contents.get(id)
  if (!content) throw new Error(t().backup.versionGone)
  return content.data
}

/**
 * Every earlier version, and the copy made before a database upgrade (FR-10.6). The database of
 * the versions stays, empty: deleting it would wait for every tab that has it open, and one that
 * the phone put to sleep never lets go.
 */
export async function deleteSnapshots(): Promise<void> {
  await snapshotDb.transaction('rw', snapshotDb.tables, () => Promise.all(snapshotDb.tables.map((table) => table.clear())))
  await Dexie.delete(PREMIGRATION_DB)
}
