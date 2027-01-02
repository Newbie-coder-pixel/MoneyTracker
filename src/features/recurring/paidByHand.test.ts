import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { showToast } from '../../components/toast'
import { processRecurring } from '../../db/recurring'
import { db } from '../../db/schema'
import { CASH_WALLET_ID, ensureSeeded } from '../../db/seed'
import { computeBalances } from '../../lib/balance'
import { upcomingBills } from '../../lib/bills'
import { todayKey } from '../../lib/dates'
import { monthPeriodOf } from '../../lib/period'
import { safeToSpend } from '../../lib/safeToSpend'
import { schedulePushUpdate } from '../../pwa/push'
import { refreshReminders } from '../reminders/refresh'
import { bringBackBill, skipPaidBill } from './paidByHand'

vi.mock('../../components/toast', () => ({ showToast: vi.fn() }))
vi.mock('../../pwa/push', () => ({ schedulePushUpdate: vi.fn() }))

const at = (moment: string) => vi.setSystemTime(new Date(moment))

/** Everywhere the app speaks of this bill. */
async function seen() {
  const today = todayKey()
  // A turn of its own, after the one that was started and not waited for.
  await refreshReminders()
  const [wallets, txs, recurring, occurrences] = await Promise.all([db.wallets.toArray(), db.transactions.toArray(), db.recurring.toArray(), db.recurringOccurrences.toArray()])
  const handled = new Set(occurrences.filter((o) => o.status !== 'pending').map((o) => `${o.recurringId}:${o.date}`))
  return {
    sum: safeToSpend({ wallets, balances: computeBalances(wallets, txs, today), txs, recurring, occurrences }, monthPeriodOf(today, 1), today, 0).needed.map((n) => n.date),
    next7Days: upcomingBills({ recurring, handled, cards: wallets, txs }, today, 7).map((b) => b.date),
    bell: (await db.reminders.where('status').equals('active').toArray()).filter((r) => r.kind === 'bill').map((r) => r.title),
    recorded: txs.map((tx) => tx.date).sort(),
  }
}
const THERE = { sum: ['2027-01-15'], next7Days: ['2027-01-15'], bell: ['Kos jatuh tempo besok'], recorded: [] }
const GONE = { sum: [], next7Days: [], bell: [], recorded: [] }

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.clearAllMocks()
  at('2027-01-14T09:00:00')
  await Promise.all(db.tables.map((table) => table.clear()))
  await ensureSeeded()
  await db.recurring.add({
    id: 'kos', name: 'Kos', template: { type: 'expense', amount: 900_000, categoryId: 'cat-housing', walletId: CASH_WALLET_ID, note: '' },
    frequency: 'monthly', interval: 1, dayOfMonth: 15, startDate: '2026-12-15', mode: 'auto', paused: false, lastProcessedDate: '2027-01-14', createdAt: 0,
  })
})
afterEach(() => void vi.useRealTimers())

it('takes a paid bill out of the sum, the bills of the next 7 days and the bell, and "Urungkan" puts it back everywhere', async () => {
  expect(await seen()).toEqual(THERE)

  expect(await skipPaidBill('kos', '2027-01-15')).toBe(true)
  expect(await seen()).toEqual(GONE)
  expect(schedulePushUpdate).toHaveBeenCalledTimes(1)
  const [message, options] = vi.mocked(showToast).mock.lastCall!
  expect([message, options?.action?.label, options?.duration]).toEqual(['Jadwal tanggal ini dilewati. Pastikan pembayarannya sudah dicatat.', 'Urungkan', 5000])

  options!.action!.onClick()
  await vi.waitFor(() => expect(schedulePushUpdate).toHaveBeenCalledTimes(2))
  expect(await seen()).toEqual(THERE)
  expect(await db.recurringOccurrences.count()).toBe(0)
})

it('brings it back days later as well, and the schedule records it on its date', async () => {
  await skipPaidBill('kos', '2027-02-15')
  const [{ id }] = await db.recurringOccurrences.toArray()
  at('2027-02-14T09:00:00')
  await processRecurring()
  expect(await seen()).toMatchObject({ sum: [], next7Days: [], bell: [], recorded: ['2027-01-15'] })
  await bringBackBill(id)
  expect(await seen()).toMatchObject({ sum: ['2027-02-15'], next7Days: ['2027-02-15'], bell: ['Kos jatuh tempo besok'] })
  at('2027-02-15T00:01:00')
  await processRecurring()
  expect((await seen()).recorded).toEqual(['2027-01-15', '2027-02-15'])
})

it('says nothing about a bill that was recorded in the meantime', async () => {
  at('2027-01-15T00:01:00')
  await processRecurring()
  expect(await skipPaidBill('kos', '2027-01-15')).toBe(false)
  expect(showToast).not.toHaveBeenCalled()
  expect((await seen()).recorded).toEqual(['2027-01-15'])
})
