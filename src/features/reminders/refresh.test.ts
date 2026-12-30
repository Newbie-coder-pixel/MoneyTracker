import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setReminderStatus } from '../../db/reminders'
import { db } from '../../db/schema'
import { createAdjustment, deleteTransaction, restoreTransactions } from '../../db/transactions'
import type { Transaction } from '../../db/types'
import { refreshReminders } from './refresh'

const tx = (over: Partial<Transaction>): Transaction => ({
  id: Math.random().toString(),
  type: 'expense',
  amount: 0,
  walletId: 'cc',
  date: '2026-09-10',
  time: '12:00',
  note: '',
  createdAt: 0,
  updatedAt: 0,
  ...over,
})
const pay = (amount: number, date: string) => db.transactions.add(tx({ type: 'transfer', amount, walletId: 'bca', toWalletId: 'cc', date }))

/** Rebuilds the reminder center at a local moment; the credit-card reminders it then shows. */
async function shownAt(moment: string) {
  const now = new Date(moment)
  await refreshReminders(now)
  const active = await db.reminders.where('status').equals('active').toArray()
  return active.filter((r) => r.kind === 'credit' && r.dueAt <= now.getTime()).sort((a, b) => a.dueAt - b.dueAt)
}
const titles = async (moment: string) => (await shownAt(moment)).map((r) => r.title)

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
  await db.wallets.add({
    id: 'cc',
    name: 'BCA Card',
    type: 'credit',
    color: '',
    icon: '',
    initialBalance: 0,
    initialDate: '2026-01-01',
    includeInTotal: true,
    statementDay: 25,
    dueDay: 3,
    archived: false,
    order: 0,
    createdAt: 0,
  })
  await db.transactions.add(tx({ amount: 1_000_000 })) // statement 25 Sep, due 3 Oct
})

describe('credit-card reminders', () => {
  it('stay in the reminder center after the due date until the bill is paid', async () => {
    expect(await titles('2026-10-03T09:00:00')).toEqual(['Tagihan BCA Card jatuh tempo hari ini'])
    expect(await titles('2026-10-04T00:01:00')).toEqual(['Tagihan BCA Card lewat jatuh tempo (3 Okt)'])
    await pay(400_000, '2026-10-05')
    expect((await shownAt('2026-10-20T09:00:00')).map((r) => [r.title, r.body])).toEqual([
      ['Tagihan BCA Card lewat jatuh tempo (3 Okt)', 'Tagihan belum lunas: Rp 600.000.'],
    ])
    await pay(600_000, '2026-10-20')
    expect(await titles('2026-10-20T10:00:00')).toEqual([])
  })

  it('come back the next day when an overdue one is dismissed', async () => {
    const [reminder] = await shownAt('2026-10-04T09:00:00')
    await setReminderStatus(reminder.id, 'dismissed')
    expect(await titles('2026-10-04T20:00:00')).toEqual([])
    expect(await titles('2026-10-05T00:01:00')).toEqual(['Tagihan BCA Card lewat jatuh tempo (3 Okt)'])
  })

  it('name the unpaid part of the old bill after a new statement, next to the new bill', async () => {
    await db.transactions.add(tx({ amount: 300_000, date: '2026-10-10' })) // statement 25 Oct, due 3 Nov
    expect((await shownAt('2026-11-02T09:00:00')).map((r) => [r.title, r.body])).toEqual([
      ['Sisa tagihan lalu BCA Card lewat jatuh tempo (3 Okt)', 'Tagihan belum lunas: Rp 1.000.000.'],
      ['Tagihan BCA Card jatuh tempo besok', 'Tagihan belum lunas: Rp 300.000.'],
    ])
  })
})

describe('a bill that is settled or reopened without saving a transaction', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-04T09:00:00') }))
  afterEach(() => vi.useRealTimers())

  it('leaves or returns to the reminder center at once: Sesuaikan saldo, hapus, urungkan', async () => {
    const credit = async () => (await db.reminders.where('status').equals('active').toArray()).filter((r) => r.kind === 'credit').map((r) => r.body)
    const unpaid = ['Tagihan belum lunas: Rp 1.000.000.']
    await refreshReminders()
    expect(await credit()).toEqual(unpaid)

    // From here on nothing asks for a refresh by hand.
    await createAdjustment('cc', 1_000_000)
    await vi.waitFor(async () => expect(await credit()).toEqual([]))
    const [adjustment] = await db.transactions.filter((row) => row.type === 'adjustment').toArray()
    const removed = await deleteTransaction(adjustment.id)
    await vi.waitFor(async () => expect(await credit()).toEqual(unpaid))
    await restoreTransactions(removed)
    await vi.waitFor(async () => expect(await credit()).toEqual([]))
  })
})

describe('refreshReminders', () => {
  it('runs one at a time, so a rebuild for yesterday cannot finish after the one for today', async () => {
    // Yesterday's rebuild has more to write, so it would end last if both ran at once.
    await db.recurring.bulkAdd(
      ['a', 'b', 'c', 'd'].map((id) => ({
        id,
        name: id,
        template: { type: 'expense' as const, amount: 1_000, walletId: 'cc', note: '' },
        frequency: 'yearly' as const,
        interval: 1,
        startDate: '2026-10-03',
        mode: 'confirm' as const,
        paused: false,
        createdAt: 0,
      })),
    )
    // The 5-minute timer and the day change ask at the same moment around midnight.
    await Promise.all([refreshReminders(new Date('2026-10-03T23:59:59')), refreshReminders(new Date('2026-10-04T00:00:01'))])
    const daily = (await db.reminders.toArray()).filter((r) => r.kind === 'daily')
    expect(daily).toEqual([]) // "not logged yet" was about 3 October
  })
})
