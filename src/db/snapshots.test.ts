import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { backupAgeDays, BACKUP_REMINDER_DAYS, checkBackup, type BackupFile } from '../lib/backup'
import { totalsOf } from '../lib/totals'
import { exportAsIs, exportBackup, markBackedUp, readAllData } from './backup'
import { checkBudgets } from './budgets'
import { PREMIGRATION_DB } from './migrationBackup'
import { processRecurring } from './recurring'
import { applyRestore, deleteAllData, planRestore, type RestoreMode, type RestoreSource } from './restore'
import { db, SCHEMA_VERSION } from './schema'
import { ensureSeeded } from './seed'
import { getSettings, setSetting } from './settings'
import { DataChangedError, listSnapshots, loadSnapshot, snapshotDb, SnapshotError } from './snapshots'
import type { Recurring, Transaction } from './types'

const TODAY = '2026-12-30'
const DAY = 86_400_000

const tx = (over: Partial<Transaction>): Transaction => ({
  id: 'tx',
  type: 'expense',
  amount: 25_000,
  categoryId: 'cat-food',
  walletId: 'wallet-cash',
  date: TODAY,
  time: '12:00',
  note: '',
  createdAt: 1,
  updatedAt: 1,
  ...over,
})

const restore = async (source: RestoreSource, mode: RestoreMode = source.snapshotId === undefined ? 'replace' : 'version') => applyRestore(source, planRestore(await readAllData(), source.data, mode, {}, TODAY).preview)
const version = async (id: number): Promise<RestoreSource> => ({ data: await loadSnapshot(id), snapshotId: id })
const ids = async () => (await listSnapshots()).map((s) => s.id)
const everything = async () => Object.fromEntries(await Promise.all(db.tables.map(async (table) => [table.name, await table.toArray()] as const)))
/** A file with one transaction, called `id`. */
const fileWith = async (id: string): Promise<BackupFile> => ({ app: 'money-tracker', schemaVersion: SCHEMA_VERSION, exportedAt: '', data: { ...(await readAllData()), transactions: [tx({ id })] } })
/** Runs a restore that fails halfway, while it writes the categories. */
async function failing(run: () => Promise<void>) {
  const broken = () => {
    throw new Error('Storage is full')
  }
  db.categories.hook('creating', broken)
  try {
    await expect(run()).rejects.toThrow('Storage is full')
  } finally {
    db.categories.hook('creating').unsubscribe(broken)
  }
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(`${TODAY}T10:00:00`))
  // Deleted, not emptied, so the numbers start at 1 in every test.
  await snapshotDb.delete({ disableAutoOpen: false })
  await Promise.all(db.tables.map((table) => table.clear()))
  await ensureSeeded()
  await setSetting('onboarded', true)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('a snapshot', () => {
  it('is saved before every restore and wipe, with what the list shows', async () => {
    await db.wallets.update('wallet-cash', { initialBalance: 100_000 })
    await db.transactions.add(tx({}))
    await restore(await fileWith('a'), 'replace')
    await restore(await fileWith('b'), 'merge')
    await restore(await version(1))
    expect(await listSnapshots()).toMatchObject([
      { id: 3, before: 'version', transactions: 2, balance: 50_000, takenAt: Date.now() },
      { id: 2, before: 'merge', transactions: 1, balance: 75_000 },
      { id: 1, before: 'replace', transactions: 1, balance: 75_000 },
    ])
    await deleteAllData({ snapshotsToo: false })
    expect((await listSnapshots())[0]).toMatchObject({ before: 'delete', transactions: 1, balance: 75_000 })
  })

  it('never changes the last backup or hides the backup reminder', async () => {
    const lastBackupAt = Date.now() - 40 * DAY
    await setSetting('lastBackupAt', lastBackupAt)
    await db.transactions.add(tx({}))
    const reminder = async () => {
      const settings = await getSettings()
      return [settings.lastBackupAt, settings.backupSnoozedUntil, backupAgeDays(settings.lastBackupAt, [{ createdAt: 1 }], Date.now())! > BACKUP_REMINDER_DAYS]
    }
    const due = [lastBackupAt, undefined, true]

    await failing(async () => restore(await fileWith('a')))
    expect(await reminder()).toEqual(due)
    await restore(await fileWith('b'), 'merge')
    expect(await reminder()).toEqual(due)
    await restore(await version(2))
    expect(await reminder()).toEqual(due)
    // Nor does an emergency copy, which may not restore, or a backup that never left the app.
    await markBackedUp(await exportAsIs())
    const check = await exportBackup()
    expect(await reminder()).toEqual(due)
    if (check.ok) await markBackedUp(check.file)
    expect(await reminder()).toEqual([Date.now(), undefined, false])
  })

  it('is an exact copy without the PIN, also of a row that a backup would refuse', async () => {
    await db.transactions.bulkAdd([tx({}), tx({ id: 'broken', amount: 1.5, walletId: 'gone', date: 'yesterday' })])
    await db.recurring.add({ id: 'half', name: 'Rusak' } as never)
    await setSetting('pinHash', 'secret')
    await setSetting('pinSalt', 'salt')
    await setSetting('hideBalance', true)
    const data = await readAllData()
    expect(checkBackup({ app: 'money-tracker', schemaVersion: SCHEMA_VERSION, data }, SCHEMA_VERSION).ok).toBe(false)

    await deleteAllData({ snapshotsToo: false })
    const [{ id }] = await listSnapshots()
    expect(await loadSnapshot(id)).toEqual(data)
    expect(JSON.stringify(await snapshotDb.contents.toArray())).not.toContain('secret')

    await restore(await version(id))
    expect(await readAllData()).toEqual(data)
    expect((await getSettings()).pinHash).toBeUndefined()
  })

  it('from weeks ago comes back as it was, and what the schedules missed since is in the preview', async () => {
    const kos: Recurring = { id: 'kos', name: 'Kos', template: { type: 'expense', amount: 1_500_000, categoryId: 'cat-housing', walletId: 'wallet-cash', note: '' }, frequency: 'monthly', interval: 1, dayOfMonth: 1, startDate: '2026-12-01', mode: 'auto', paused: false, lastProcessedDate: TODAY, createdAt: 1 }
    await db.recurring.add(kos)
    await db.budgets.add({ id: 'food', categoryId: 'cat-food', period: '2026-12', amount: 900_000, autoRepeat: true, alerted80: false, alerted100: false })
    const data = await readAllData()
    await deleteAllData({ snapshotsToo: false })

    vi.setSystemTime(new Date('2027-02-10T10:00:00'))
    const source = await version(1)
    const { preview } = planRestore(await readAllData(), source.data, 'version', {}, '2027-02-10')
    expect(preview.after).toMatchObject({ caughtUp: 2, totals: { balance: -3_000_000, transactions: 2, budgets: 3 } })
    await applyRestore(source, preview)
    expect(await readAllData()).toEqual(data)

    // The daily tasks, which run right after it.
    await processRecurring()
    await checkBudgets(['2027-02-10'])
    expect(totalsOf(await readAllData(), '2027-02-10')).toEqual(preview.after?.totals)
  })

  it('comes back without a category that was deleted but is still in use, as its preview says', async () => {
    await db.transactions.add(tx({ categoryId: 'cat-admin-fee' }))
    await db.categories.delete('cat-admin-fee')
    const data = await readAllData()
    await deleteAllData({ snapshotsToo: false })
    const source = await version(1)
    const { preview } = planRestore(await readAllData(), source.data, 'version', {}, TODAY)
    await applyRestore(source, preview)
    expect(await readAllData()).toEqual(data)
    expect(preview.after?.totals).toEqual(totalsOf(data, TODAY))
  })

  it('is saved before the transaction of the change begins', async () => {
    const order: string[] = []
    const add = snapshotDb.snapshots.add.bind(snapshotDb.snapshots)
    vi.spyOn(snapshotDb.snapshots, 'add').mockImplementation((...args) => add(...args).then((id) => (order.push('snapshot saved'), id)))
    const file = await fileWith('a')
    const seen = () => void order.push('phone changed')
    db.transactions.hook('creating', seen)
    try {
      await restore(file)
    } finally {
      db.transactions.hook('creating').unsubscribe(seen)
    }
    expect(order).toEqual(['snapshot saved', 'phone changed'])
  })

  it('has the very data that gets replaced: a change that slips in after it stops the restore', async () => {
    await db.transactions.add(tx({}))
    const file = await fileWith('a')
    // Another tab adds a note, which shows in no preview, just before the change begins.
    const transaction = db.transaction.bind(db) as (...args: unknown[]) => Promise<unknown>
    const late = async (...args: unknown[]) => {
      if (args[0] === 'rw') await db.transactions.update('tx', { note: 'Kopi' })
      return transaction(...args)
    }
    vi.spyOn(db, 'transaction').mockImplementation(late as never)
    await expect(restore(file)).rejects.toThrow(DataChangedError)
    expect(await db.transactions.toArray()).toEqual([tx({ note: 'Kopi' })])
    expect(await ids()).toEqual([])
  })

  it('stops everything when it cannot be saved', async () => {
    await db.transactions.add(tx({}))
    await setSetting('pinHash', 'mine')
    const file = await fileWith('a')
    const before = await everything()
    vi.spyOn(snapshotDb.contents, 'add').mockRejectedValue(new Error('QuotaExceededError'))
    await expect(restore(file)).rejects.toThrow(SnapshotError)
    await expect(restore(file, 'merge')).rejects.toThrow('tidak ada yang diubah')
    await expect(deleteAllData({ snapshotsToo: false })).rejects.toThrow(SnapshotError)
    expect(await everything()).toEqual(before)
    expect(await ids()).toEqual([])
  })
})

describe('the earlier versions', () => {
  /** Three good ones: before "a" (id 1), before "b" (2) and before "c" (3). */
  beforeEach(async () => {
    for (const id of ['a', 'b', 'c']) await restore(await fileWith(id))
  })

  it('are the last three', async () => {
    expect(await ids()).toEqual([3, 2, 1])
    await restore(await fileWith('d'))
    expect(await ids()).toEqual([4, 3, 2])
    expect(await snapshotDb.contents.toCollection().primaryKeys()).toEqual([2, 3, 4])
  })

  it('always include the one being restored', async () => {
    await restore(await version(1))
    expect(await ids()).toEqual([4, 3, 1])
    await failing(async () => restore(await version(1)))
    expect(await ids()).toEqual([4, 3, 1])
  })

  it('survive any number of failed tries, which leave nothing behind themselves', async () => {
    for (let i = 0; i < 5; i++) await failing(async () => restore(await fileWith('d')))
    expect(await ids()).toEqual([3, 2, 1])
    expect(await snapshotDb.contents.toCollection().primaryKeys()).toEqual([1, 2, 3])
  })

  it('keep the last one when the app was closed right after the change, and drop that of a change cut off before', async () => {
    // Closed before tidying up: the change went through, but its snapshot isn't marked yet.
    await snapshotDb.snapshots.update(3, { replaced: false })
    // Closed during the change: the phone still has this data itself.
    await snapshotDb.snapshots.add({ takenAt: 1, before: 'replace', schemaVersion: SCHEMA_VERSION, transactions: 1, balance: 0, replaced: false })
    await snapshotDb.contents.add({ id: 4, data: await readAllData() })
    await restore(await fileWith('d'))
    expect(await ids()).toEqual([5, 3, 2])
  })

  it('are still known as good ones when the app lost its own database', async () => {
    await Promise.all(db.tables.map((table) => table.clear()))
    await ensureSeeded()
    await restore(await version(2))
    expect(await ids()).toEqual([4, 3, 2])
  })

  it('are all deleted with the data on request, with the copy from before a database upgrade', async () => {
    await new Promise((resolve) => {
      const open = indexedDB.open(PREMIGRATION_DB, 1)
      open.onsuccess = () => resolve(open.result.close())
    })
    const databases = async () => (await indexedDB.databases()).map((d) => d.name)
    expect(await databases()).toContain(PREMIGRATION_DB)
    await deleteAllData({ snapshotsToo: true })
    expect(await databases()).not.toContain(PREMIGRATION_DB)
    expect(await ids()).toEqual([])
    expect(await snapshotDb.contents.count()).toBe(0)
    expect(await db.transactions.count()).toBe(0)

    // The next restore starts a new list, but no number is used twice.
    await restore(await fileWith('d'))
    expect(await ids()).toEqual([4])
  })

  it('are deleted, and the data after them, also while a sleeping tab keeps their database open', async () => {
    // It doesn't close its connection when asked to, as a tab that is awake does.
    const asleep = await new Promise<IDBDatabase>((resolve) => {
      const open = indexedDB.open(snapshotDb.name)
      open.onsuccess = () => resolve(open.result)
    })
    await deleteAllData({ snapshotsToo: true })
    expect(await ids()).toEqual([])
    expect(await snapshotDb.contents.count()).toBe(0)
    expect(await db.transactions.count()).toBe(0)
    asleep.close()
  })

  it('go first: when deleting them fails, the data stays', async () => {
    const before = await everything()
    vi.spyOn(Dexie, 'delete').mockRejectedValue(new Error('blocked'))
    await expect(deleteAllData({ snapshotsToo: true })).rejects.toThrow('blocked')
    expect(await everything()).toEqual(before)
  })
})
