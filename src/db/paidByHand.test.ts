import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DateKey, Recurring } from './types'
import { markPaid, processRecurring, unmarkPaid } from './recurring'
import { db } from './schema'
import { CASH_WALLET_ID, ensureSeeded } from './seed'

// "Sudah dibayar" (FR-4.5): a bill that was paid and recorded by hand before its date.

/** The rent, on the 1st of each month. */
const kos = (over: Partial<Recurring> = {}): Recurring => ({
  id: 'kos', name: 'Kos', template: { type: 'expense', amount: 900_000, categoryId: 'cat-housing', walletId: CASH_WALLET_ID, note: '' },
  frequency: 'monthly', interval: 1, dayOfMonth: 1, startDate: '2026-12-01', mode: 'auto', paused: false, lastProcessedDate: '2027-01-28', createdAt: 0, ...over,
})
/** A moment on the phone, and the daily run that belongs to it. */
const at = (date: DateKey, time = '09:00') => vi.setSystemTime(new Date(`${date}T${time}:00`))
async function dayComes(...dates: DateKey[]) {
  for (const date of dates) {
    at(date, '00:01')
    await processRecurring()
  }
}
const recorded = async () => (await db.transactions.toArray()).map((tx) => tx.date).sort()
const dates = async () => (await db.recurringOccurrences.orderBy('[recurringId+date]').toArray()).map((o) => `${o.date} ${o.status}`)

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  at('2027-01-28')
  await Promise.all(db.tables.map((table) => table.clear()))
  await ensureSeeded()
})
afterEach(() => void vi.useRealTimers())

describe('a date that was marked as paid', () => {
  it('is skipped by the schedule, which goes on as usual on the next one', async () => {
    await db.recurring.add(kos())
    await markPaid('kos', '2027-02-01')
    // The payment itself is up to the user.
    expect(await recorded()).toEqual([])
    await dayComes('2027-02-01', '2027-02-02')
    expect([await recorded(), await dates()]).toEqual([[], ['2027-02-01 skipped']])
    await dayComes('2027-03-01', '2027-04-01')
    expect([await recorded(), await dates()]).toEqual([['2027-03-01', '2027-04-01'], ['2027-02-01 skipped', '2027-03-01 done', '2027-04-01 done']])
  })

  it('does not wait for confirmation either', async () => {
    await db.recurring.add(kos({ mode: 'confirm' }))
    await markPaid('kos', '2027-02-01')
    await dayComes('2027-02-01', '2027-03-01')
    expect([await recorded(), await dates()]).toEqual([[], ['2027-02-01 skipped', '2027-03-01 pending']])
  })

  it('stays skipped when nobody opened the app until after the next one', async () => {
    await db.recurring.add(kos())
    await markPaid('kos', '2027-02-01')
    await dayComes('2027-03-15')
    expect(await recorded()).toEqual(['2027-03-01'])
  })

  it('is one of the times of a schedule that ends after a number of them', async () => {
    await db.recurring.add(kos({ startDate: '2027-02-01', maxCount: 3 }))
    await markPaid('kos', '2027-02-01')
    await dayComes('2027-02-01', '2027-03-01', '2027-04-01', '2027-05-01')
    expect(await recorded()).toEqual(['2027-03-01', '2027-04-01'])
  })

  it('stays as it is when it was recorded, skipped or marked in the meantime', async () => {
    await db.recurring.add(kos())
    await dayComes('2027-02-01')
    expect(await markPaid('kos', '2027-02-01')).toBeUndefined()
    expect(await dates()).toEqual(['2027-02-01 done'])
    const both = await Promise.all([markPaid('kos', '2027-03-01'), markPaid('kos', '2027-03-01')])
    expect(both.filter(Boolean)).toHaveLength(1)
    expect(await dates()).toEqual(['2027-02-01 done', '2027-03-01 skipped'])
  })
})

describe('"Urungkan" and "Batalkan"', () => {
  it('leave nothing of it, and the schedule records the date when it comes', async () => {
    await db.recurring.add(kos())
    await unmarkPaid((await markPaid('kos', '2027-02-01'))!)
    expect([await dates(), await recorded(), await db.recurring.toArray()]).toEqual([[], [], [kos()]])
    await dayComes('2027-02-01')
    expect([await recorded(), await dates()]).toEqual([['2027-02-01'], ['2027-02-01 done']])
  })

  it('has it recorded after all when its day came in between, and no other date a second time', async () => {
    await db.recurring.add(kos({ frequency: 'daily', dayOfMonth: undefined }))
    at('2027-01-28', '23:59')
    const id = (await markPaid('kos', '2027-01-30'))!
    // The phone was put away with the message still on the screen.
    await dayComes('2027-01-29', '2027-01-30', '2027-01-31')
    expect(await recorded()).toEqual(['2027-01-29', '2027-01-31'])
    await unmarkPaid(id)
    expect(await recorded()).toEqual(['2027-01-29', '2027-01-30', '2027-01-31'])
    expect((await db.recurring.get('kos'))?.lastProcessedDate).toBe('2027-01-31')
  })

  it('has a bill of today recorded at once, whether it was marked before the daily run or after it', async () => {
    // Before it: that one waits while there are too many missed dates, for example. After it: the schedule got this day only then.
    for (const lastProcessedDate of ['2027-01-27', '2027-01-28']) {
      await Promise.all([db.recurring.clear(), db.recurringOccurrences.clear(), db.transactions.clear()])
      await db.recurring.add(kos({ dayOfMonth: 28, lastProcessedDate }))
      const id = (await markPaid('kos', '2027-01-28'))!
      await processRecurring()
      expect(await recorded()).toEqual([])
      await unmarkPaid(id)
      expect([await dates(), await recorded()], lastProcessedDate).toEqual([['2027-01-28 done'], ['2027-01-28']])
    }
  })

  it('does not get a schedule going that waits because the date of the phone was once ahead (FR-7.4)', async () => {
    await db.recurring.add(kos({ lastProcessedDate: '2027-06-30' }))
    for (const date of ['2027-02-01', '2027-01-28']) {
      await unmarkPaid((await markPaid('kos', date))!)
      expect((await db.recurring.get('kos'))?.lastProcessedDate, date).toBe('2027-06-30')
    }
  })

  it('does nothing when it was undone already', async () => {
    await db.recurring.add(kos())
    const id = (await markPaid('kos', '2027-02-01'))!
    await unmarkPaid(id)
    await dayComes('2027-02-01')
    await unmarkPaid(id)
    expect([await recorded(), await dates()]).toEqual([['2027-02-01'], ['2027-02-01 done']])
  })
})
