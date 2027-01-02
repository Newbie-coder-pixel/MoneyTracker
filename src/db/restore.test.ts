import 'fake-indexeddb/auto'
import type { Table } from 'dexie'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import august20 from '../../e2e/fixtures/backup-2026-08-20-with-pin.json'
import { BACKUP_TABLES, checkBackup, type BackupFile } from '../lib/backup'
import { computeBalances } from '../lib/balance'
import type { OpeningChoices } from '../lib/merge'
import { totalsOf } from '../lib/totals'
import { openBackupFile, prepareBackup, readBackupFile } from '../features/backup/backupFile'
import { exportBackup, markBackedUp, readAllData } from './backup'
import { setBudget } from './budgets'
import { processRecurring } from './recurring'
import { applyRestore, deleteAllData, planRestore, type RestoreMode, type RestorePreview, type RestoreSource } from './restore'
import { db, SCHEMA_VERSION } from './schema'
import { CASH_WALLET_ID, ensureSeeded } from './seed'
import { getSettings, setSetting } from './settings'
import { DataChangedError, listSnapshots, loadSnapshot } from './snapshots'
import { saveTransaction } from './transactions'
import { TOTAL_BUDGET_ID, type Recurring, type Transaction, type Wallet } from './types'

const TODAY = '2026-12-30'
const setToday = (date: string) => vi.setSystemTime(new Date(`${date}T10:00:00`))

const bca: Wallet = {
  id: 'bca',
  name: 'BCA',
  type: 'bank',
  color: '#2563eb',
  icon: 'landmark',
  initialBalance: 5_000_000,
  initialDate: '2026-01-01',
  includeInTotal: true,
  archived: false,
  order: 1,
  createdAt: 1,
}
const kos: Recurring = {
  id: 'kos',
  name: 'Kos',
  template: { type: 'expense', amount: 1_500_000, categoryId: 'cat-housing', walletId: 'bca', note: '' },
  frequency: 'monthly',
  interval: 1,
  dayOfMonth: 1,
  startDate: '2026-08-01',
  mode: 'confirm',
  paused: false,
  lastProcessedDate: TODAY,
  createdAt: 1,
}
const tx = (over: Partial<Transaction>): Transaction => ({
  id: 'tx',
  type: 'expense',
  amount: 25_000,
  categoryId: 'cat-food',
  walletId: 'bca',
  date: '2026-12-10',
  time: '12:00',
  note: '',
  createdAt: 1,
  updatedAt: 1,
  ...over,
})

/** A backup of what is on the phone now, as it comes back from the file. */
const backup = async (): Promise<BackupFile> => JSON.parse(JSON.stringify(await exportBackup())).file
const previewOf = async (source: RestoreSource, mode: RestoreMode, choices: OpeningChoices = {}, today = TODAY): Promise<RestorePreview> =>
  planRestore(await readAllData(), source.data, mode, choices, today).preview
const restore = async (source: RestoreSource, mode: RestoreMode, choices?: OpeningChoices, today?: string) => {
  const preview = await previewOf(source, mode, choices, today)
  await applyRestore(source, preview)
  return preview
}
const pin = async () => [(await db.settings.get('pinHash'))?.value, (await db.settings.get('pinSalt'))?.value]
/** Every row on the phone, to see that nothing changed. */
const everything = async () => Object.fromEntries(await Promise.all(db.tables.map(async (table) => [table.name, await table.toArray()] as const)))
const balances = async (today = TODAY) => Object.fromEntries(computeBalances(await db.wallets.toArray(), await db.transactions.toArray(), today))
const startAfresh = async () => {
  await Promise.all(db.tables.map((table) => table.clear()))
  await ensureSeeded()
  await setSetting('onboarded', true)
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  setToday(TODAY)
  await startAfresh()
  await db.wallets.add(bca)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('the PIN', () => {
  it('never goes into a backup, and a restore keeps the one of this phone', async () => {
    await setSetting('pinHash', 'old')
    await setSetting('pinSalt', 'old')
    const file = await backup()
    expect(file.data.settings.map((row) => row.key)).not.toContain('pinHash')

    await setSetting('pinHash', 'new')
    await setSetting('pinSalt', 'new')
    // As the version before this one wrote it.
    file.data.settings.push({ key: 'pinHash', value: 'old' }, { key: 'pinSalt', value: 'old' })
    await restore(file, 'replace')
    expect(await pin()).toEqual(['new', 'new'])

    await setSetting('pinHash', undefined)
    await setSetting('pinSalt', undefined)
    await restore(file, 'replace')
    expect(await pin()).toEqual([undefined, undefined])
    await db.transactions.add(tx({}))
    await restore(file, 'merge')
    expect(await pin()).toEqual([undefined, undefined])
  })

  it('is still in a file of an older version, so restoring one leaves a note to replace that file', async () => {
    const note = async () => (await getSettings()).pinInOldBackup
    const file = await backup()
    await restore(file, 'replace')
    expect(await note()).toBeUndefined()

    file.data.settings.push({ key: 'pinHash', value: 'old' }, { key: 'pinSalt', value: 'old' })
    await restore(file, 'replace')
    expect(await note()).toBe(true)
    // The note is about this phone's file: the next backup doesn't have it, nor bring it back.
    const next = await backup()
    expect(next.data.settings.map((row) => row.key)).not.toContain('pinInOldBackup')
    await setSetting('pinInOldBackup', undefined)
    await restore(next, 'replace')
    expect(await note()).toBeUndefined()

    await db.transactions.add(tx({}))
    await restore(file, 'merge')
    expect(await note()).toBe(true)
  })

  it.each(['replace', 'merge', 'version'] as const)('keeps its wrong attempts and its delay: a restore neither sets nor clears them (%s)', async (mode) => {
    for (const tries of [{ wrong: 7, left: 300_000, at: Date.now() }, undefined]) {
      await setSetting('pinTries', tries)
      const file = await backup()
      expect(file.data.settings.map((row) => row.key)).not.toContain('pinTries')
      const checked = checkBackup({ ...file, data: { ...file.data, settings: [...file.data.settings, { key: 'pinTries', value: { wrong: 0, left: 0, at: 0 } }] } }, SCHEMA_VERSION)
      if (!checked.ok) throw new Error(checked.error)
      await restore(checked.file, mode)
      expect((await getSettings()).pinTries).toEqual(tries)
    }
    for (const { id } of await listSnapshots()) expect((await loadSnapshot(id)).settings.map((row) => row.key)).not.toContain('pinTries')
  })

  it.each([true, false])('is removed by "Hapus semua data" (earlier versions too: %s)', async (snapshotsToo) => {
    await setSetting('pinHash', 'new')
    await setSetting('pinSalt', 'new')
    await setSetting('pinTries', { wrong: 7, left: 300_000, at: Date.now() })
    await setSetting('biometricCredentialId', 'finger')
    await setSetting('pushClientId', 'this-phone')
    await deleteAllData({ snapshotsToo })
    expect(await pin()).toEqual([undefined, undefined])
    // Biometric unlock goes with the PIN; the push registration belongs to the phone.
    expect(await getSettings()).toMatchObject({ onboarded: false, pushClientId: 'this-phone' })
    expect(await db.settings.bulkGet(['biometricCredentialId', 'pinTries'])).toEqual([undefined, undefined])
  })
})

describe('the eye on Beranda (FR-4.4)', () => {
  const hidden = async () => (await getSettings()).hideBalance

  it.each(['replace', 'merge', 'version'] as const)('is not opened by a restore, also when the data is of a phone that had it open (%s)', async (mode) => {
    await setSetting('hideBalance', false)
    const open = await backup()
    await setSetting('hideBalance', true)
    await restore(open, mode)
    expect(await hidden()).toBe(true)
    await setSetting('hideBalance', false)
    await restore(open, mode)
    expect(await hidden()).toBe(false)
  })

  it.each(['replace', 'version'] as const)('closes with data of a phone that had it closed (%s)', async (mode) => {
    await setSetting('hideBalance', true)
    const closed = await backup()
    await setSetting('hideBalance', false)
    await restore(closed, mode)
    expect(await hidden()).toBe(true)
  })
})

describe('"Sisihkan" (FR-4.5)', () => {
  const kept = async () => (await getSettings()).amountToKeep

  it('comes back with a backup, and is 0 after one that was made before it existed', async () => {
    expect(await kept()).toBe(0)
    await setSetting('amountToKeep', 200_000)
    const file = await backup()
    await setSetting('amountToKeep', 50_000)
    await restore(file, 'replace')
    expect(await kept()).toBe(200_000)

    const old = checkBackup(august20, SCHEMA_VERSION)
    if (!old.ok) throw new Error(old.error)
    await restore(old.file, 'replace')
    expect(await kept()).toBe(0)
  })

  it('stays as it is here in a merge, unless nothing was ever set here', async () => {
    await setSetting('amountToKeep', 200_000)
    const file = await backup()
    await db.transactions.add(tx({}))
    // Nothing to keep is an answer as well.
    for (const mine of [50_000, 0]) {
      await setSetting('amountToKeep', mine)
      await restore(file, 'merge')
      expect(await kept()).toBe(mine)
    }
    await db.settings.delete('amountToKeep')
    await restore(file, 'merge')
    expect(await kept()).toBe(200_000)
  })
})

describe('merge', () => {
  it('asks which opening balance is right, and saves nothing without an answer', async () => {
    await db.transactions.add(tx({ id: 'theirs', amount: 100_000 }))
    const file = await backup()
    await db.transactions.clear()
    await db.wallets.update('bca', { initialBalance: 4_000_000, initialDate: '2026-02-01' })
    await db.transactions.add(tx({ id: 'mine', amount: 30_000 }))

    const open = await previewOf(file, 'merge')
    expect(open.after).toBeUndefined()
    expect(open.questions).toEqual([
      {
        id: 'bca',
        name: 'BCA',
        person: false,
        phone: { initialBalance: 4_000_000, initialDate: '2026-02-01' },
        backup: { initialBalance: 5_000_000, initialDate: '2026-01-01' },
        result: { phone: 3_870_000, backup: 4_870_000 },
      },
    ])
    const before = await everything()
    await expect(applyRestore(file, open)).rejects.toThrow(DataChangedError)
    expect(await everything()).toEqual(before)

    await restore(file, 'merge', { bca: 'phone' })
    expect(await db.wallets.get('bca')).toMatchObject({ initialBalance: 4_000_000, initialDate: '2026-02-01' })
    expect((await balances()).bca).toBe(3_870_000)
    // The same file again only asks the same question; this time the backup is right.
    await restore(file, 'merge', { bca: 'backup' })
    expect(await db.wallets.get('bca')).toEqual(bca)
    expect((await balances()).bca).toBe(4_870_000)
  })

  it('keeps one admin fee when the transfer was edited here since the backup', async () => {
    const draft = { type: 'transfer', amount: 100_000, walletId: 'bca', toWalletId: CASH_WALLET_ID, date: '2026-12-10', time: '10:00', note: '' } as const
    const { id } = await saveTransaction({ ...draft, adminFee: 2_500 })
    const file = await backup()
    await saveTransaction({ ...draft, adminFee: 6_500 }, id)

    await restore(file, 'merge')
    expect((await db.transactions.where('linkedId').equals(id).toArray()).map((fee) => fee.amount)).toEqual([6_500])
  })

  it('does not add a scheduled transaction this phone recorded itself', async () => {
    const recorded = { recurringId: 'kos', occurrenceDate: '2026-12-01', date: '2026-12-01', amount: 1_500_000 }
    await db.transactions.add(tx({ ...recorded, id: 'other-phone' }))
    const file = await backup()
    await db.transactions.clear()
    await db.transactions.add(tx({ ...recorded, id: 'this-phone' }))

    await restore(file, 'merge')
    expect((await db.transactions.toArray()).map((t) => t.id)).toEqual(['this-phone'])
  })

  it('closes a waiting bill that the backup has as done, so it cannot be recorded twice', async () => {
    await db.recurring.add(kos)
    const occurrence = { id: 'occ', recurringId: 'kos', date: '2026-12-01', createdAt: 1, updatedAt: 1 }
    await db.transactions.add(tx({ id: 'paid', recurringId: 'kos', occurrenceDate: '2026-12-01', date: '2026-12-01', amount: 1_500_000 }))
    await db.recurringOccurrences.add({ ...occurrence, status: 'done', transactionId: 'paid' })
    const file = await backup()
    await db.transactions.clear()
    await db.recurringOccurrences.clear()
    await db.recurringOccurrences.add({ ...occurrence, id: 'waiting', status: 'pending' })

    await restore(file, 'merge')
    expect(await db.recurringOccurrences.toArray()).toMatchObject([{ status: 'done', transactionId: 'paid' }])
    expect(await db.transactions.count()).toBe(1)
  })

  it('does not count as a backup of this phone', async () => {
    await setSetting('lastBackupAt', 1)
    await db.transactions.add(tx({}))
    const file = await backup()
    await db.settings.delete('lastBackupAt')
    await db.transactions.clear()
    await restore(file, 'merge')
    expect(await db.transactions.count()).toBe(1)
    expect(await db.settings.get('lastBackupAt')).toBeUndefined()
  })
})

describe('the last backup after "Ganti semua data" (FR-9.4)', () => {
  const lastBackupAt = async () => (await getSettings()).lastBackupAt
  /** A backup made on 10 December, on a phone whose last backup before it was on the 1st. */
  async function december10(): Promise<BackupFile> {
    setToday('2026-12-10')
    await setSetting('lastBackupAt', Date.parse('2026-12-01'))
    const file = await backup()
    setToday(TODAY)
    await setSetting('lastBackupAt', Date.now())
    return file
  }

  it('is the file itself, not what was known when it was made', async () => {
    const file = await december10()
    await restore(file, 'replace')
    expect(await lastBackupAt()).toBe(new Date('2026-12-10T10:00:00').getTime())
  })

  it('is not in the future when the other phone was ahead, or the reminder would stay away until then', async () => {
    await restore({ ...(await december10()), exportedAt: '2031-01-01T00:00:00.000Z' }, 'replace')
    expect(await lastBackupAt()).toBe(Date.now())
  })

  it.each([
    ['an emergency copy, which does not count', { unchecked: true as const }],
    ['a file without a date', { exportedAt: '' }],
  ])('is the one its data knows of for %s', async (_case, over) => {
    await restore({ ...(await december10()), ...over }, 'replace')
    expect(await lastBackupAt()).toBe(Date.parse('2026-12-01'))
  })
})

/** Two phones that went their own way from the same start, with something of every kind to merge. */
async function otherPhone(): Promise<BackupFile> {
  await db.wallets.add({ ...bca, id: 'gopay', name: 'GoPay', type: 'ewallet', initialBalance: 200_000, order: 2 })
  await db.recurring.bulkAdd([kos, { ...kos, id: 'wifi', name: 'WiFi', template: { ...kos.template, amount: 350_000 }, mode: 'auto', startDate: '2026-10-05', dayOfMonth: 5, lastProcessedDate: '2026-10-20' }])
  await db.transactions.bulkAdd([
    tx({ id: 'both' }),
    tx({ id: 'theirs', amount: 60_000, walletId: 'gopay' }),
    tx({ id: 'move', type: 'transfer', amount: 100_000, categoryId: undefined, toWalletId: 'gopay' }),
    tx({ id: 'move-fee', amount: 2_500, categoryId: 'cat-admin-fee', linkedId: 'move' }),
  ])
  await db.budgets.add({ id: 'food-10', categoryId: 'cat-food', period: '2026-10', amount: 900_000, autoRepeat: true, alerted80: false, alerted100: false })
  const file = await backup()
  await startAfresh()
  await db.wallets.add({ ...bca, initialBalance: 4_000_000 })
  await db.recurring.add(kos)
  await db.transactions.bulkAdd([tx({ id: 'both' }), tx({ id: 'mine', amount: 10_000 }), tx({ id: 'later', amount: 5_000, date: '2027-01-02' })])
  return file
}

describe.each([
  ['replace', {}],
  ['merge', { bca: 'backup' }],
] as [RestoreMode, OpeningChoices][])('the preview of a %s', (mode, choices) => {
  it('equals the result exactly', async () => {
    const file = await otherPhone()
    const now = totalsOf(await readAllData(), TODAY)
    const { now: shownNow, after } = await restore(file, mode, choices)
    expect(shownNow).toEqual(now)
    // WiFi was last handled on 20 October: 5 November and 5 December are recorded with the restore.
    expect(after).toMatchObject({ caughtUp: 2, nothingNew: false })
    expect(totalsOf(await readAllData(), TODAY)).toEqual(after?.totals)
    expect(await balances()).toEqual(Object.fromEntries(after!.wallets.map((w) => [w.id, w.after])))
    expect(await db.transactions.count()).toBe(mode === 'merge' ? 8 : 6)
    // Nothing is left for the daily tasks that would change the numbers after all.
    expect(await processRecurring()).toEqual({ created: 0, pending: 0 })
    expect(totalsOf(await readAllData(), TODAY)).toEqual(after?.totals)
  })

  it('is refused when the data or the date has changed since', async () => {
    const file = await otherPhone()
    const preview = await previewOf(file, mode, choices)
    await db.transactions.add(tx({ id: 'just-now', amount: 7_000 }))
    let before = await everything()
    await expect(applyRestore(file, preview)).rejects.toThrow(DataChangedError)
    expect(await everything()).toEqual(before)

    const fresh = await previewOf(file, mode, choices)
    setToday('2026-12-31')
    before = await everything()
    await expect(applyRestore(file, fresh)).rejects.toThrow(DataChangedError)
    expect(await everything()).toEqual(before)
    // With the new day's numbers it goes through.
    await restore(file, mode, choices, '2026-12-31')
    expect(await db.wallets.get('gopay')).toBeDefined()
  })
})

it.each(['replace', 'merge', 'version'] as const)('schedules that missed more dates than can be real are restored as they are (%s), and the preview says so (FR-7.4)', async (mode) => {
  const file = await otherPhone()
  const wrongYear: Recurring = { ...kos, id: 'salah', name: 'Salah tahun', frequency: 'daily', dayOfMonth: undefined, startDate: '1900-01-01', lastProcessedDate: undefined }
  file.data.recurring.push(wrongYear)
  const before = await db.transactions.count()
  const { after } = await restore(file, mode, { bca: 'backup' })
  // 1 January 1900 up to today, and the two of WiFi. None of them is recorded: no transactions are added but those in the file.
  expect(after).toMatchObject({ caughtUp: 0, tooManyMissed: { dates: 46_387, name: 'Salah tahun', startDate: '1900-01-01' } })
  expect(await db.transactions.count()).toBe(mode === 'merge' ? before + 3 : 4)
  expect(await db.recurringOccurrences.count()).toBe(0)
  expect(await db.recurring.get('salah')).toEqual(JSON.parse(JSON.stringify(wrongYear)))
  // The daily run leaves them alone as well, so they are still there once the year is right.
  expect(await processRecurring()).toEqual({ created: 0, pending: 0 })
  expect((await db.recurring.get('wifi'))?.lastProcessedDate).toBe('2026-10-20')
  await db.recurring.update('salah', { startDate: '2026-12-29' })
  expect(await processRecurring()).toEqual({ created: 2, pending: 2 })
})

it('merging the same file a second time changes nothing', async () => {
  const file = await otherPhone()
  await restore(file, 'merge', { bca: 'backup' })
  const before = await readAllData()
  const again = await previewOf(file, 'merge', {})
  expect(again.questions).toEqual([])
  expect(again.after).toMatchObject({ caughtUp: 0, nothingNew: true })
  await applyRestore(file, again)
  expect(await readAllData()).toEqual(before)
})

describe('people (FR-11.7)', () => {
  const riski: Wallet = { ...bca, id: 'riski', name: 'Riski', type: 'person', color: '#7c3aed', icon: 'hand-coins', initialBalance: 0, initialDate: '2000-01-01', includeInTotal: false, payLater: true, order: 2 }
  const lend = tx({ id: 'lend', type: 'transfer', categoryId: undefined, amount: 300_000, toWalletId: 'riski' })
  const repay: Recurring = { ...kos, id: 'repay', name: 'Cicilan Riski', template: { type: 'transfer', amount: 200_000, walletId: 'riski', toWalletId: 'bca', note: '' }, mode: 'auto', dayOfMonth: 5, startDate: '2026-12-05' }
  const lent = async () => {
    await db.wallets.add(riski)
    await db.transactions.bulkAdd([lend, tx({ id: 'lunch', walletId: 'riski', amount: 50_000 })])
  }

  it('come back with everything about them, and are counted apart from the wallets', async () => {
    await lent()
    const before = await readAllData()
    const file = await backup()
    await startAfresh()
    const preview = await restore(file, 'replace')
    const { wallets, transactions } = JSON.parse(JSON.stringify(before))
    expect(await readAllData()).toMatchObject({ wallets, transactions })
    expect(await balances()).toMatchObject({ bca: 4_700_000, riski: 250_000 })
    expect(preview).toMatchObject({ now: { wallets: 1, people: 0 }, after: { totals: { wallets: 2, people: 1, balance: 4_700_000 } } })
    expect(preview.after?.wallets.map((w) => [w.id, w.person, w.now, w.after])).toEqual([['wallet-cash', false, 0, 0], ['bca', false, undefined, 4_700_000], ['riski', true, undefined, 250_000]])
  })

  it('come along in a merge, once', async () => {
    await lent()
    const file = await backup()
    await db.wallets.delete('riski')
    await db.transactions.clear()
    await restore(file, 'merge')
    expect(await balances()).toMatchObject({ bca: 4_700_000, riski: 250_000 })
    expect((await previewOf(file, 'merge')).after).toMatchObject({ nothingNew: true })
  })

  it('ask in a merge what was owed before, when that differs, and take the amount with its date', async () => {
    await lent()
    const file = await backup()
    await db.wallets.update('riski', { initialBalance: -80_000, initialDate: '2026-12-15' })
    const { questions, after } = await previewOf(file, 'merge')
    expect(after).toBeUndefined()
    // From the 15th on, what happened before is in the 80.000 already.
    expect(questions).toMatchObject([{ id: 'riski', person: true, phone: { initialBalance: -80_000 }, backup: { initialBalance: 0, initialDate: '2000-01-01' }, result: { phone: -80_000, backup: 250_000 } }])
    await restore(file, 'merge', { riski: 'backup' })
    expect(await balances()).toMatchObject({ riski: 250_000 })
    expect((await previewOf({ ...file, data: { ...file.data, wallets: [{ ...bca, initialBalance: 1 }] } }, 'merge')).questions).toMatchObject([{ id: 'bca', person: false }])
  })

  it('have a payment by schedule wait here too, when it is more than they owe by now (FR-11.5)', async () => {
    await lent()
    await db.recurring.add({ ...repay, lastProcessedDate: '2026-12-04' })
    const file = await backup()
    await startAfresh()
    // 250.000 is owed: the 200.000 of December is recorded, and the one of January would be 150.000 too much.
    const preview = await restore(file, 'replace', {}, '2027-01-06').catch(() => null)
    expect(preview).toBeNull()
    setToday('2027-01-06')
    expect((await restore(file, 'replace', {}, '2027-01-06')).after).toMatchObject({ caughtUp: 1 })
    expect((await db.recurringOccurrences.toArray()).map((o) => [o.date, o.status]).sort()).toEqual([['2026-12-05', 'done'], ['2027-01-05', 'pending']])
    expect(await balances('2027-01-06')).toMatchObject({ riski: 50_000 })
  })
})

describe('a failure in the middle', () => {
  /** Runs something that fails as soon as it writes to `table`. */
  const failing = async (table: Table, run: () => Promise<unknown>) => {
    const broken = () => {
      throw new Error('Storage is full')
    }
    table.hook('creating', broken)
    try {
      await expect(run()).rejects.toThrow('Storage is full')
    } finally {
      table.hook('creating').unsubscribe(broken)
    }
  }

  it.each(['replace', 'merge'] as RestoreMode[])('leaves everything as it was (%s)', async (mode) => {
    await db.recurring.add(kos)
    await db.transactions.add(tx({ id: 'theirs' }))
    await db.recurringOccurrences.add({ id: 'occ', recurringId: 'kos', date: '2026-12-01', status: 'skipped', createdAt: 1, updatedAt: 1 })
    const file = await backup()
    await startAfresh()
    await setSetting('pinHash', 'mine')
    await db.wallets.add(bca)
    await db.transactions.add(tx({ id: 'mine' }))
    const before = await everything()

    // By then the wallets, categories, transactions, budgets and schedules have been written.
    await failing(db.recurringOccurrences, () => restore(file, mode))
    expect(await everything()).toEqual(before)
    // And the very same restore works once the cause is gone.
    await restore(file, mode)
    expect((await db.transactions.toArray()).map((t) => t.id)).toEqual(mode === 'merge' ? ['mine', 'theirs'] : ['theirs'])
  })

  it('leaves everything as it was when an earlier version is restored', async () => {
    await db.transactions.add(tx({ id: 'earlier' }))
    await db.reminders.add({ id: 'r', kind: 'bill', refId: 'x', title: '', body: '', dueAt: 1, status: 'done', createdAt: 1 })
    await deleteAllData({ snapshotsToo: false })
    await db.transactions.add(tx({ id: 'mine', walletId: CASH_WALLET_ID }))
    const [{ id }] = await listSnapshots()
    const source = { data: await loadSnapshot(id), snapshotId: id }
    const before = await everything()

    await failing(db.reminders, () => restore(source, 'version'))
    expect(await everything()).toEqual(before)
    await restore(source, 'version')
    expect((await db.transactions.toArray()).map((t) => t.id)).toEqual(['earlier'])
  })

  it('leaves everything as it was when deleting all data fails', async () => {
    await db.transactions.add(tx({}))
    const before = await everything()
    await failing(db.wallets, () => deleteAllData({ snapshotsToo: false }))
    expect(await everything()).toEqual(before)
  })
})

describe('an old backup', () => {
  /** A phone last used on 20 August, with rent on the 1st and savings on the 31st. */
  async function august(): Promise<BackupFile> {
    setToday('2026-08-20')
    await db.wallets.update(CASH_WALLET_ID, { initialDate: '2026-01-01' })
    await db.recurring.bulkAdd([
      { ...kos, mode: 'auto', lastProcessedDate: undefined },
      { ...kos, id: 'nabung', name: 'Nabung', mode: 'auto', template: { type: 'transfer', amount: 200_000, walletId: 'bca', toWalletId: CASH_WALLET_ID, note: '' }, dayOfMonth: 31, lastProcessedDate: undefined },
    ])
    await processRecurring()
    const file = await backup()
    setToday(TODAY)
    await startAfresh()
    return file
  }

  it.each(['replace', 'merge'] as RestoreMode[])('gets every missed month once, as the preview says (%s)', async (mode) => {
    const file = await august()
    expect(file.data.transactions.map((t) => t.date)).toEqual(['2026-08-01'])

    // A phone that was just set up has its own Cash wallet, opened today.
    const { after } = await restore(file, mode, { [CASH_WALLET_ID]: 'backup' })
    expect(after?.caughtUp).toBe(8)
    const dates = async (id: string) => (await db.transactions.where('recurringId').equals(id).sortBy('date')).map((t) => t.date)
    expect(await dates('kos')).toEqual(['2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01', '2026-12-01'])
    // Days that a month doesn't have fall on its last one; 31 December hasn't come yet.
    expect(await dates('nabung')).toEqual(['2026-08-31', '2026-09-30', '2026-10-31', '2026-11-30'])
    expect(await balances()).toEqual({ bca: 5_000_000 - 5 * 1_500_000 - 4 * 200_000, [CASH_WALLET_ID]: 800_000 })
    expect(totalsOf(await readAllData(), TODAY)).toEqual(after?.totals)

    // Opening the app again, today and tomorrow.
    expect(await processRecurring()).toEqual({ created: 0, pending: 0 })
    setToday('2026-12-31')
    expect(await processRecurring()).toEqual({ created: 1, pending: 0 })
    expect(await dates('nabung')).toEqual(['2026-08-31', '2026-09-30', '2026-10-31', '2026-11-30', '2026-12-31'])
  })

  it('repeats its budgets in the periods that began since', async () => {
    setToday('2026-08-20')
    await setBudget({ key: '2026-08', start: '2026-08-01', end: '2026-08-31' }, 'cat-food', 900_000)
    const file = await backup()
    setToday(TODAY)
    const { after } = await restore(file, 'replace')
    expect((await db.budgets.toArray()).map((b) => b.period).sort()).toEqual(['2026-08', '2026-12'])
    expect(after?.totals.budgets).toBe(2)
  })

  it('gets "Biaya Admin" back when it was deleted but a transfer fee still uses it', async () => {
    await saveTransaction({ type: 'transfer', amount: 100_000, walletId: 'bca', toWalletId: CASH_WALLET_ID, date: '2026-12-10', time: '10:00', note: '', adminFee: 2_500 })
    await db.categories.delete('cat-admin-fee')
    const file = await backup()
    const { after } = await restore(file, 'replace')
    expect(await db.categories.get('cat-admin-fee')).toMatchObject({ name: 'Biaya Admin', kind: 'expense' })
    expect(await db.categories.count()).toBe(after?.totals.categories)
  })
})

/** Makes a backup file, forgets everything about it, and gets the backup back from the file alone. */
async function throughFile(password: string | null): Promise<BackupFile> {
  const { file } = await prepareBackup(await backup(), 'backup.json', password)
  const content = await readBackupFile(new Blob([await file.text()]))
  const check = content.kind === 'protected' && password ? await openBackupFile(content.content, password) : content.kind === 'backup' && !password && { ok: true as const, file: content.file }
  if (!check || !check.ok) throw new Error('Not the kind of file that was asked for')
  return check.file
}

it.each([null, 'kucing oren 77 '])('backup, delete all, restore: the wallets, balances, budgets and schedules are identical (password: %s)', async (password) => {
  await db.wallets.bulkAdd([
    { ...bca, id: 'old', name: 'Lama', initialBalance: 0, archived: true, order: 3 },
    { ...bca, id: 'later', name: 'Nanti', initialBalance: 700_000, initialDate: '2027-06-01', order: 4 },
    { ...bca, id: 'card', name: 'Kartu', type: 'credit', initialBalance: -250_000, creditLimit: 5_000_000, statementDay: 25, dueDay: 31, order: 5 },
  ])
  await db.recurring.bulkAdd([kos, { ...kos, id: 'archived', template: { ...kos.template, walletId: 'old' }, mode: 'auto', paused: true, endDate: '2027-08-01', maxCount: 12 }])
  await db.recurringOccurrences.add({ id: 'occ', recurringId: 'kos', date: '2026-12-01', status: 'done', transactionId: 'rent', createdAt: 1, updatedAt: 1 })
  await db.transactions.bulkAdd([
    tx({ id: 'rent', amount: 1_500_000, recurringId: 'kos', occurrenceDate: '2026-12-01', date: '2026-12-01' }),
    tx({ id: 'orphan', recurringId: 'a-deleted-schedule', occurrenceDate: '2026-11-03', date: '2026-11-03' }),
    tx({ id: 'salary', type: 'income', categoryId: 'cat-salary', amount: 8_000_000 }),
    tx({ id: 'back', type: 'refund', amount: 5_000 }),
    tx({ id: 'fix', type: 'adjustment', categoryId: undefined, amount: -12_345 }),
    tx({ id: 'scheduled', date: '2027-01-15' }),
  ])
  await saveTransaction({ type: 'transfer', amount: 100_000, walletId: 'bca', toWalletId: 'card', date: '2026-12-10', time: '10:00', note: '', adminFee: 2_500 })
  await setSetting('monthStartDay', 25)
  await setBudget({ key: '2026-12', start: '2026-12-25', end: '2027-01-24' }, TOTAL_BUDGET_ID, 6_000_000)
  await setBudget({ key: '2026-12', start: '2026-12-25', end: '2027-01-24' }, 'cat-food', 900_000)
  const saved = async () => ({ wallets: await db.wallets.toArray(), budgets: await db.budgets.toArray(), recurring: await db.recurring.toArray(), occurrences: await db.recurringOccurrences.toArray(), transactions: await db.transactions.toArray(), balances: await balances() })
  const before = await saved()

  const file = await throughFile(password)
  await deleteAllData({ snapshotsToo: true })
  expect(await db.transactions.count()).toBe(0)
  expect((await getSettings()).onboarded).toBe(false)
  await restore(file, 'replace')
  expect(await saved()).toEqual(before)
  expect(await getSettings()).toMatchObject({ monthStartDay: 25, onboarded: true })
})

it('leaves no table out of a backup', () => {
  expect([...BACKUP_TABLES].sort()).toEqual(db.tables.map((table) => table.name).sort())
})

it('names the broken row instead of making a backup that cannot be restored', async () => {
  await db.transactions.add(tx({ walletId: 'gone' }))
  expect(await exportBackup()).toMatchObject({ ok: false, broken: { table: 'transactions', field: 'missingWallet', row: { id: 'tx' } } })
  expect(await db.settings.get('lastBackupAt')).toBeUndefined()
  await db.transactions.delete('tx')
  expect(checkBackup(await backup(), SCHEMA_VERSION).ok).toBe(true)
})

it('counts a backup only once the file is known to be saved, from the moment it was made (FR-9.4)', async () => {
  setToday('2026-12-29')
  const file = await backup()
  setToday(TODAY)
  expect((await getSettings()).lastBackupAt).toBeUndefined()
  await markBackedUp(file)
  expect((await getSettings()).lastBackupAt).toBe(new Date('2026-12-29T10:00:00').getTime())
})

describe('a downloaded backup that nobody has confirmed yet (FR-9.4)', () => {
  const made = '2026-12-29T03:00:00.000Z'
  const state = async () => {
    const { lastBackupAt, unconfirmedBackup } = await getSettings()
    return [lastBackupAt, unconfirmedBackup]
  }
  beforeEach(() => setSetting('unconfirmedBackup', made))

  it('is known to this phone only, until it or a newer one counts', async () => {
    const file = await backup()
    expect(file.data.settings.map((row) => row.key)).not.toContain('unconfirmedBackup')
    expect(await state()).toEqual([undefined, made])
    await markBackedUp({ exportedAt: made })
    expect(await state()).toEqual([Date.parse(made), undefined])

    await setSetting('unconfirmedBackup', made)
    await markBackedUp(file)
    expect(await state()).toEqual([Date.now(), undefined])
  })

  it('says nothing any more once other data has taken the place of what is in it', async () => {
    const file = await backup()
    // Merging only adds to this phone's data.
    await restore(file, 'merge')
    expect(await state()).toEqual([undefined, made])
    await restore({ data: file.data }, 'version')
    expect(await state()).toEqual([undefined, undefined])
    await setSetting('unconfirmedBackup', made)
    await restore({ ...file, unchecked: true }, 'replace')
    expect(await state()).toEqual([undefined, undefined])
  })
})
