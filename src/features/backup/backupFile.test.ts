import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { downloadFile } from '../../components/download'
import { exportBackup, readAllData } from '../../db/backup'
import { db } from '../../db/schema'
import { ensureSeeded } from '../../db/seed'
import { getSettings, setSetting } from '../../db/settings'
import type { Recurring, Transaction } from '../../db/types'
import { backupFileName, isOutdated, type BackupFile } from '../../lib/backup'
import { fromBase64Url, toBase64Url } from '../../lib/base64'
import { CannotOpenError } from '../../lib/protectedBackup'
import { downloadBackup, openBackupFile, prepareBackup, readBackupFile, type PreparedBackup } from './backupFile'

vi.mock('../../components/download', () => ({ downloadFile: vi.fn() }))

const PASSWORD = 'kucing oren 77'
const NOW = '2026-12-30T10:00:00'
const tx: Transaction = { id: 'tx', type: 'expense', amount: 25_000, categoryId: 'cat-food', walletId: 'wallet-cash', date: '2026-12-10', time: '12:00', note: 'Kopi', createdAt: 1, updatedAt: 1 }
const kos: Recurring = { id: 'kos', name: 'Kos', template: { type: 'expense', amount: 5, categoryId: 'cat-housing', walletId: 'wallet-cash', note: '' }, frequency: 'monthly', interval: 1, startDate: '2027-02-01', mode: 'auto', paused: false, lastProcessedDate: '2026-12-30', createdAt: 1 }

async function backup(): Promise<BackupFile> {
  const check = await exportBackup()
  if (!check.ok) throw new Error(check.error)
  return check.file
}
const prepare = (file: BackupFile, password: string | null): Promise<PreparedBackup> => prepareBackup(file, backupFileName(file), password)
const prepared = async (password: string | null) => prepare(await backup(), password)
const jsonOf = async ({ file }: PreparedBackup) => JSON.parse(await file.text())
const read = (json: unknown) => readBackupFile(new Blob([JSON.stringify(json)]))
/** The content of a protected file, waiting for its password. */
async function locked(json: unknown) {
  const content = await read(json)
  if (content.kind !== 'protected') throw new Error('Not protected')
  return content.content
}
const everything = async () => Object.fromEntries(await Promise.all(db.tables.map(async (table) => [table.name, await table.toArray()] as const)))

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(NOW))
  await Promise.all(db.tables.map((table) => table.clear()))
  await ensureSeeded()
  await db.transactions.add(tx)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('prepareBackup', () => {
  it('makes a .json file of the same name with and without a password', async () => {
    for (const password of [null, PASSWORD]) {
      const { file, backup, isProtected } = await prepared(password)
      expect([file.name, file.type, isProtected]).toEqual(['money-tracker-backup-2026-12-30 1000.json', 'application/json', password !== null])
      expect(backup).toMatchObject({ exportedAt: new Date(NOW).toISOString(), data: { transactions: [tx] } })
    }
    expect(await jsonOf(await prepared(null))).toEqual((await prepared(null)).backup)
    expect(await (await prepared(PASSWORD)).file.text()).not.toContain('Kopi')
  })

  it('is of the moment the data was read, however long the password took', async () => {
    const asked = await backup()
    vi.setSystemTime(new Date('2026-12-31T00:05:00'))
    await db.transactions.update('tx', { note: 'Teh' })
    const { file, backup: content } = await prepare(asked, PASSWORD)
    expect(file.name).toBe('money-tracker-backup-2026-12-30 1000.json')
    expect(content).toEqual(asked)
    expect(await openBackupFile(await locked(JSON.parse(await file.text())), PASSWORD)).toEqual({ ok: true, file: asked })
    // What changed since is not in it, and the screen says so.
    expect(isOutdated(content, await readAllData())).toBe(true)
  })

  it('opens a protected file again with the same password before it is ready, and fails when that does', async () => {
    const decrypt = vi.spyOn(crypto.subtle, 'decrypt')
    await prepared(PASSWORD)
    expect(decrypt).toHaveBeenCalledTimes(1)
    decrypt.mockRejectedValueOnce(new Error('OperationError'))
    await expect(prepared(PASSWORD)).rejects.toThrow(CannotOpenError)
    // It opens, but what comes out isn't a good backup.
    decrypt.mockResolvedValueOnce(new TextEncoder().encode('{"app":"money-tracker"}').buffer)
    await expect(prepared(PASSWORD)).rejects.toThrow('good backup')
  })

  it('never stores the password or counts as a backup by itself', async () => {
    const before = await everything()
    await prepared(PASSWORD)
    expect(await everything()).toEqual(before)
  })
})

describe('downloadBackup', () => {
  beforeEach(() => vi.mocked(downloadFile).mockReset())

  it('can be confirmed from the moment the download starts, because the app may be left right then', async () => {
    const made = await prepared(PASSWORD)
    let atDownload: ReturnType<typeof getSettings> | undefined
    vi.mocked(downloadFile).mockImplementation(() => void (atDownload = getSettings()))
    await downloadBackup(made)
    expect(vi.mocked(downloadFile).mock.calls).toEqual([[made.file.name, made.file, 'application/json']])
    expect((await atDownload)?.unconfirmedBackup).toBe(made.backup.exportedAt)
  })

  it('still downloads when that cannot be stored, as on a phone that is full', async () => {
    const log = vi.spyOn(console, 'error').mockReturnValue()
    vi.spyOn(db.settings, 'put').mockRejectedValue(new Error('QuotaExceededError'))
    await downloadBackup(await prepared(null))
    expect(downloadFile).toHaveBeenCalledTimes(1)
    expect(log).toHaveBeenCalledTimes(1)
  })
})

describe('reading a file', () => {
  it('reads the date of the backup inside the encryption, whatever it says outside', async () => {
    const json = { ...(await jsonOf(await prepared(PASSWORD))), exportedAt: '2020-01-01T00:00:00.000Z', schemaVersion: 99, data: {} }
    const check = await openBackupFile(await locked(json), PASSWORD)
    expect(check).toMatchObject({ ok: true, file: { exportedAt: new Date(NOW).toISOString(), schemaVersion: 1, data: { transactions: [tx] } } })
  })

  it('changes nothing with a wrong password or a changed file', async () => {
    const json = await jsonOf(await prepared(PASSWORD))
    const content = fromBase64Url(json.content)
    content[50] ^= 1
    const before = await everything()
    await expect(openBackupFile(await locked(json), 'kucing oren 78')).rejects.toThrow(CannotOpenError)
    await expect(openBackupFile(await locked({ ...json, content: toBase64Url(content) }), PASSWORD)).rejects.toThrow(CannotOpenError)
    expect(await everything()).toEqual(before)
  })

  it('does not ask for the password of a file that is damaged or from a newer app', async () => {
    const json = await jsonOf(await prepared(PASSWORD))
    expect(await read({ ...json, iterations: 1e12 })).toEqual({ kind: 'error', error: expect.stringContaining('rusak') })
    expect(await read({ ...json, protected: 2 })).toEqual({ kind: 'error', error: expect.stringContaining('versi aplikasi yang lebih baru') })
  })

  it('still takes a plain backup, and says what is wrong with any other file', async () => {
    const { backup } = await prepared(null)
    expect(await read(backup)).toEqual({ kind: 'backup', file: backup })
    expect(await read({ app: 'lain' })).toEqual({ kind: 'error', error: 'File bukan backup Money Tracker.' })
    expect(await readBackupFile(new Blob(['{"app":']))).toEqual({ kind: 'error', error: expect.stringContaining('tidak bisa dibaca') })
  })
})

describe('isOutdated', () => {
  it('is true once the data changes, but not for what the app keeps up by itself', async () => {
    await db.recurring.add(kos)
    const { backup } = await prepared(PASSWORD)
    const outdated = async () => isOutdated(backup, await readAllData())
    expect(await outdated()).toBe(false)

    await setSetting('lastBackupAt', Date.now())
    await db.recurring.update('kos', { lastProcessedDate: '2026-12-31' })
    await db.reminders.add({ id: 'r', kind: 'daily', refId: '2026-12-31', title: '', body: '', dueAt: 1, status: 'active', createdAt: 1 })
    expect(await outdated()).toBe(false)

    const changes = [() => db.transactions.update('tx', { note: 'Teh' }), () => db.recurring.update('kos', { paused: true }), () => setSetting('monthStartDay', 25), () => db.transactions.delete('tx')]
    for (const change of changes) {
      const { backup: before } = await prepared(null)
      await change()
      expect(isOutdated(before, await readAllData())).toBe(true)
    }
  })
})
