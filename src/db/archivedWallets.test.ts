import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { todayKey } from '../lib/dates'
import { confirmOccurrence, processRecurring, saveRecurring } from './recurring'
import { db } from './schema'
import { deleteTransaction, duplicateTransaction, restoreTransactions, saveTransaction } from './transactions'
import type { Recurring, RecurringTemplate, Wallet } from './types'
import { archiveBlocker, archivedWithBalance, archiveWallet } from './wallets'

const wallet = (id: string, name: string): Wallet => ({
  id,
  name,
  type: 'bank',
  color: '',
  icon: '',
  initialBalance: 0,
  initialDate: '2026-01-01',
  includeInTotal: true,
  archived: false,
  order: 0,
  createdAt: 0,
})

const rent: RecurringTemplate = { type: 'expense', amount: 1_500_000, categoryId: 'cat-housing', walletId: 'bca', note: '' }
const saving = (walletId: string, toWalletId: string): RecurringTemplate => ({ type: 'transfer', amount: 200_000, walletId, toWalletId, note: '' })

/** Monthly on the 1st, recorded up to September. */
const schedule = (over: Partial<Recurring> = {}): Recurring => ({
  id: 'kos',
  name: 'Kos',
  template: rent,
  frequency: 'monthly',
  interval: 1,
  dayOfMonth: 1,
  startDate: '2026-01-01',
  mode: 'auto',
  paused: false,
  lastProcessedDate: '2026-09-30',
  createdAt: 0,
  ...over,
})

const archive = (id: string) => db.wallets.update(id, { archived: true })
const pending = () => db.recurringOccurrences.where('status').equals('pending').toArray()

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
  await db.wallets.bulkAdd([wallet('bca', 'BCA'), wallet('gopay', 'GoPay'), wallet('cash', 'Cash')])
})

describe('archiving a wallet (FR-3.8)', () => {
  it('is blocked while an active schedule pays from it or into it, naming the schedules', async () => {
    await db.recurring.bulkAdd([
      schedule(),
      schedule({ id: 'nabung', name: 'Nabung', template: saving('cash', 'bca') }),
      schedule({ id: 'netflix', name: 'Netflix', template: { ...rent, walletId: 'gopay' } }),
    ])
    expect(await archiveBlocker('bca')).toContain('Kos, Nabung.')
    expect(await archiveBlocker('gopay')).toContain('Netflix.')
    await expect(archiveWallet('bca')).rejects.toThrow('Kos, Nabung.')
    expect((await db.wallets.get('bca'))?.archived).toBe(false)
  })

  it('is allowed when the schedules are paused or finished', async () => {
    await db.recurring.bulkAdd([
      schedule({ id: 'paused', paused: true }),
      schedule({ id: 'ended', endDate: '2026-09-15' }),
      schedule({ id: 'counted', maxCount: 9 }), // January to September
    ])
    expect(await archiveBlocker('bca')).toBeNull()
  })

  it('counts a schedule that starts far in the future as active', async () => {
    await db.recurring.add(schedule({ startDate: '2030-01-01', lastProcessedDate: undefined }))
    expect(await archiveBlocker('bca')).toContain('Kos.')
  })

  it('is blocked while a "Terjadwal" transaction will still change its balance', async () => {
    const tx = { type: 'transfer' as const, amount: 50_000, walletId: 'cash', toWalletId: 'bca', time: '12:00', note: '' }
    const { id } = await saveTransaction({ ...tx, date: '2099-10-05' })
    expect(await archiveBlocker('bca')).toContain('5 Okt')
    await db.transactions.delete(id)
    expect(await archiveBlocker('bca')).toBeNull()
  })
})

describe('a schedule whose wallet is archived (FR-7.3)', () => {
  it.each([
    ['the wallet of an expense', 'bca', rent],
    ['the source of a transfer', 'bca', saving('bca', 'cash')],
    ['the destination of a transfer', 'bca', saving('cash', 'bca')],
  ])('is not recorded but waits for confirmation, also in Otomatis mode: %s', async (_case, archived, template) => {
    await db.recurring.add(schedule({ template }))
    await archive(archived)
    expect(await processRecurring('2026-10-01')).toEqual({ created: 0, pending: 1 })
    expect(await db.transactions.count()).toBe(0)

    const [occurrence] = await pending()
    expect(occurrence.date).toBe('2026-10-01')
    await expect(confirmOccurrence(occurrence.id)).rejects.toThrow('BCA')
    expect(await db.transactions.count()).toBe(0)
    expect(await pending()).toHaveLength(1)
  })

  it('goes to the wallet you choose, and so does the schedule from then on', async () => {
    await db.recurring.add(schedule())
    await archive('bca')
    await processRecurring('2026-10-01')
    const [occurrence] = await pending()
    await confirmOccurrence(occurrence.id, { walletId: 'gopay' })
    expect(await db.transactions.toArray()).toMatchObject([{ walletId: 'gopay', amount: 1_500_000, date: '2026-10-01' }])
    expect((await db.recurring.get('kos'))?.template).toEqual({ ...rent, walletId: 'gopay' })

    // Otomatis again: the next one needs no question.
    expect(await processRecurring('2026-11-01')).toEqual({ created: 1, pending: 0 })
    expect((await db.transactions.where('date').equals('2026-11-01').toArray())[0].walletId).toBe('gopay')
  })

  it('also asks for items that were already waiting when their wallet was archived', async () => {
    await db.recurring.add(schedule({ mode: 'confirm', template: saving('cash', 'bca') }))
    expect(await processRecurring('2026-11-01')).toEqual({ created: 0, pending: 2 })
    await db.recurring.update('kos', { paused: true })
    await archiveWallet('bca')

    const [first, second] = await pending()
    await expect(confirmOccurrence(first.id)).rejects.toThrow('BCA')
    await confirmOccurrence(first.id, { toWalletId: 'gopay', amount: 250_000 })
    expect(await db.transactions.toArray()).toMatchObject([{ walletId: 'cash', toWalletId: 'gopay', amount: 250_000 }])
    // One choice is enough for the rest of that schedule.
    await confirmOccurrence(second.id)
    expect(await db.transactions.where('toWalletId').equals('gopay').count()).toBe(2)
  })

  it('refuses a choice that is archived itself or the same as the other side', async () => {
    await db.recurring.add(schedule({ template: saving('cash', 'bca') }))
    await archive('bca')
    await archive('gopay')
    await processRecurring('2026-10-01')
    const [occurrence] = await pending()
    await expect(confirmOccurrence(occurrence.id, { toWalletId: 'gopay' })).rejects.toThrow('GoPay')
    await expect(confirmOccurrence(occurrence.id, { toWalletId: 'cash' })).rejects.toThrow('harus berbeda')
    // Nothing was half done.
    expect((await db.recurring.get('kos'))?.template.toWalletId).toBe('bca')
    expect(await db.transactions.count()).toBe(0)
  })

  it('cannot be saved with an archived wallet', async () => {
    await archive('bca')
    const { id: _id, createdAt: _createdAt, paused: _paused, lastProcessedDate: _last, ...draft } = schedule()
    await expect(saveRecurring(draft)).rejects.toThrow('BCA')
    expect(await db.recurring.count()).toBe(0)
  })
})

describe('new transactions in an archived wallet', () => {
  it('are refused when duplicating, on either side of a transfer', async () => {
    const base = { amount: 10_000, date: todayKey(), time: '12:00', note: 'Titipan' }
    const expense = await saveTransaction({ ...base, type: 'expense', categoryId: 'cat-food', walletId: 'bca' })
    const transfer = await saveTransaction({ ...base, type: 'transfer', walletId: 'cash', toWalletId: 'bca' })
    await archive('bca')
    await expect(duplicateTransaction(expense.id, '')).rejects.toThrow('BCA')
    await expect(duplicateTransaction(transfer.id, '')).rejects.toThrow('BCA')
    expect(await db.transactions.count()).toBe(2)
    // An old transaction can still be corrected.
    await saveTransaction({ ...base, type: 'expense', categoryId: 'cat-food', walletId: 'bca', note: 'Makan siang' }, expense.id)
    expect((await db.transactions.get(expense.id))?.note).toBe('Makan siang')
  })
})

describe('what a deleted transaction leaves in archived wallets', () => {
  const left = async (rows: Parameters<typeof archivedWithBalance>[0]) => (await archivedWithBalance(rows)).map(({ wallet, balance }) => [wallet.id, balance])

  it('is reported per wallet, on both sides of a transfer, until it is undone', async () => {
    const base = { amount: 10_000, date: todayKey(), time: '12:00', note: 'Titipan' }
    await saveTransaction({ ...base, type: 'income', categoryId: 'cat-salary', walletId: 'bca' })
    const { id } = await saveTransaction({ ...base, type: 'transfer', walletId: 'bca', toWalletId: 'gopay' })
    await saveTransaction({ ...base, type: 'expense', categoryId: 'cat-food', walletId: 'gopay' })
    await archiveWallet('bca')
    await archiveWallet('gopay')

    const removed = await deleteTransaction(id)
    expect(await left(removed)).toEqual([['bca', 10_000], ['gopay', -10_000]])
    await restoreTransactions(removed)
    expect(await left(removed)).toEqual([])
  })

  it('leaves out wallets in use and archived ones it did not touch', async () => {
    const base = { amount: 10_000, date: todayKey(), time: '12:00', note: 'Titipan' }
    const { id } = await saveTransaction({ ...base, type: 'expense', categoryId: 'cat-food', walletId: 'cash' })
    await db.wallets.update('bca', { archived: true, initialBalance: 5_000 })
    expect(await left(await deleteTransaction(id))).toEqual([])
  })
})
