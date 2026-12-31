import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { dueReminders } from './reminders'
import { db } from './schema'
import type { Reminder } from './types'

const reminder = (id: string, over: object = {}) => ({ id, kind: 'bill', refId: id, title: 'Kos', body: 'Rp 1.500.000', dueAt: 1000, status: 'active', link: '/lainnya/rutin', createdAt: 1, ...over }) as Reminder

beforeEach(async () => {
  await db.reminders.clear()
})

describe('dueReminders', () => {
  it('has what is open and due, the newest first', async () => {
    await db.reminders.bulkAdd([reminder('old'), reminder('new', { dueAt: 2000 }), reminder('later', { dueAt: 3000 }), reminder('gone', { status: 'dismissed' })])
    expect((await dueReminders(2500)).map((r) => r.id)).toEqual(['new', 'old'])
  })

  it('passes over a row that cannot be shown, and opens nothing outside the app', async () => {
    await db.reminders.bulkAdd([reminder('title', { title: { a: 1 } }), reminder('body', { body: { a: 1 } }), reminder('away', { link: 'https://example.com/' }), reminder('object', { link: { pathname: '/' } })])
    expect((await dueReminders(2500)).map((r) => [r.id, r.link])).toEqual([['away', undefined], ['object', undefined]])
  })
})
