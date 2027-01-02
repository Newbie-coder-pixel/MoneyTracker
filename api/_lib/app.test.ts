import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PushSubscriptionData } from './store.js'
import { newSubscription } from './testing/pushService.js'
import { DAY, HOUR, MINUTE, PHONE_IP, SECOND, startServer, type Endpoint, type TestServer } from './testing/server.js'

/**
 * The app (`src/pwa/push.ts`) and the server together, as one phone uses them: the real code of both, with a
 * made-up browser in between. Here because the app's own tests know nothing of Node.
 */

const AFTERNOON = '2026-09-30T08:00:00Z' // 15:00 in Jakarta
const EVENING = '2026-09-30T14:05:00Z' // 21:05
const TODAY = '2026-09-30'

let server: TestServer
let app: typeof import('../../src/pwa/push.js')
let data: typeof import('../../src/db/schema.js')
let browser: ReturnType<typeof makeBrowser>
/** What the app asked the server, as "logged 200". */
let asked: string[]

function makeBrowser() {
  let current: PushSubscriptionData | null = null
  const asSubscription = () => current && { endpoint: current.endpoint, toJSON: () => current, unsubscribe: async () => ((current = null), true) }
  const storage = new Map<string, string>()
  const window = Object.assign(new EventTarget(), {
    setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
    clearTimeout: (timer: ReturnType<typeof setTimeout>) => clearTimeout(timer),
    localStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => void storage.set(key, value), removeItem: (key: string) => void storage.delete(key) },
    Notification: { permission: 'granted', requestPermission: async () => 'granted' },
    PushManager: class {},
  })
  return {
    window,
    storage,
    navigator: {
      onLine: true,
      userAgent: 'a phone',
      maxTouchPoints: 1,
      serviceWorker: {
        getRegistration: async () => ({
          pushManager: { getSubscription: async () => asSubscription(), subscribe: async () => ((current = newSubscription()), asSubscription()) },
        }),
      },
    },
    /** The browser makes another subscription, as it may do at any time. */
    renew: () => void (current = newSubscription()),
  }
}

/** The app as it starts on the phone; what it stored is still there. */
async function openApp() {
  vi.resetModules()
  app = await import('../../src/pwa/push.js')
  data = await import('../../src/db/schema.js')
}

const settings = async () => (await import('../../src/db/settings.js')).getSettings()
/** What the phone keeps of its registration. */
const registration = async () => {
  const { pushEnabled, pushClientId, pushEndpoint } = await settings()
  return { pushEnabled, pushClientId, pushEndpoint }
}
async function setTime(time: string) {
  await (await import('../../src/db/settings.js')).setSetting('dailyReminderTime', time)
}
/** Saves a transaction, and waits for what the app tells the server right away and a moment later. */
async function spend() {
  const now = new Date()
  const { saveTransaction } = await import('../../src/db/transactions.js')
  await saveTransaction({ type: 'expense', amount: 10_000, categoryId: 'cat-food', walletId: 'wallet-cash', date: TODAY, time: '12:00', note: now.toISOString() })
  await settle()
  await server.passTime(4 * SECOND)
  await settle()
}
/** Until nothing is on its way any more. */
async function settle() {
  for (let quiet = 0, seen = asked.length; quiet < 15; quiet++) {
    await new Promise((resolve) => setImmediate(resolve))
    await server.until(() => true)
    if (asked.length !== seen) [quiet, seen] = [0, asked.length]
    await new Promise((resolve) => realTimeout(resolve, 1))
  }
}
const realTimeout = setTimeout
async function online(now: boolean) {
  browser.navigator.onLine = now
  if (now) browser.window.dispatchEvent(new Event('online'))
  await settle()
}
const known = async () => ((await server.redis('SMEMBERS', 'mt:clients')) as string[]).sort()
/** Other traffic from the same address, up to the limit. */
async function busyAddress(endpoint: Endpoint = 'push/key', times = 61) {
  for (let i = 0; i < times; i++) await server.call(endpoint, endpoint === 'push/subscribe' ? { body: { subscription: newSubscription(), time: '21:00', timezone: 'Asia/Jakarta' } } : {})
}

beforeEach(async () => {
  vi.stubEnv('TZ', 'Asia/Jakarta')
  server = await startServer(AFTERNOON)
  vi.stubEnv('TZ', 'Asia/Jakarta')
  browser = makeBrowser()
  asked = []
  vi.stubGlobal('window', browser.window)
  vi.stubGlobal('navigator', browser.navigator)
  vi.stubGlobal('localStorage', browser.window.localStorage)
  vi.stubGlobal('Notification', browser.window.Notification)
  vi.stubGlobal('fetch', async (input: unknown, init?: RequestInit) => {
    if (!String(input).startsWith('/api/')) return server.upstash.fetch(input, init)
    if (!browser.navigator.onLine) throw new TypeError('Load failed')
    const endpoint = String(input).slice('/api/'.length) as Endpoint
    const answer = await server.call(endpoint, { body: init?.body ?? undefined, headers: { 'x-forwarded-for': PHONE_IP } })
    asked.push(`${endpoint.slice('push/'.length)} ${answer.status}`)
    return new Response(answer.text, { status: answer.status, headers: answer.headers })
  })
  await openApp()
  await Promise.all(data.db.tables.map((table) => table.clear()))
  await (await import('../../src/db/seed.js')).ensureSeeded()
})
afterEach(() => server.stop())

describe('registering again', () => {
  it('happens by itself when the app is opened after 90 days', async () => {
    expect(await app.enablePush()).toEqual({ ok: true })
    const before = (await settings()).pushClientId
    await server.passTime(91 * DAY)
    await server.cron()
    expect(await known()).toEqual([])
    await openApp()
    await app.syncPushOnOpen()
    const { pushClientId, pushEnabled } = await settings()
    expect(pushEnabled).toBe(true)
    expect(pushClientId).not.toBe(before)
    expect(await known()).toEqual([pushClientId])
    await server.setTime('2026-12-30T14:05:00Z')
    await server.cron()
    expect(server.push.received()).toEqual(['daily'])
  })

  it('takes along what was done today: no second reminder, and none for a day that is logged', async () => {
    await app.enablePush()
    await setTime('15:05')
    await app.pushUpdate()
    await server.passTime(10 * MINUTE)
    await server.cron()
    expect(server.push.received()).toEqual(['daily'])
    await server.post('push/unsubscribe', { pushClientId: (await settings()).pushClientId }) // the server lost it
    await openApp()
    await app.syncPushOnOpen()
    await server.passTime(15 * MINUTE)
    await server.cron()
    expect(server.push.received()).toEqual(['daily'])
    expect(await known()).toHaveLength(1)
  })

  it('tells the server that today is logged already', async () => {
    await spend()
    expect(asked).toEqual([])
    await app.enablePush()
    await settle()
    await server.setTime(EVENING)
    await server.cron()
    expect(server.push.received()).toEqual([])
    await server.passTime(DAY)
    await server.cron()
    expect(server.push.received()).toEqual(['daily'])
  })

  it('says nothing about a day on which only an older transaction was changed', async () => {
    await app.enablePush()
    await spend()
    await server.passTime(DAY)
    asked = []
    const { saveTransaction } = await import('../../src/db/transactions.js')
    const [lunch] = await data.db.transactions.toArray()
    await saveTransaction({ type: 'expense', amount: 12_000, categoryId: 'cat-food', walletId: 'wallet-cash', date: TODAY, time: '12:00', note: 'Makan siang' }, lunch.id)
    await settle()
    await server.passTime(4 * SECOND)
    await settle()
    expect(asked).toEqual(['update 200'])
    await server.setTime('2026-10-01T14:05:00Z') // 21:05
    await server.cron()
    expect(server.push.received()).toEqual(['daily'])
  })

  it('also when the server lost the registration on the day itself', async () => {
    await app.enablePush()
    await server.redis('DEL', `mt:client:${(await settings()).pushClientId}`)
    await spend()
    expect(asked).toContain('logged 404')
    expect(asked).toContain('update 404')
    await server.setTime(EVENING)
    await server.cron()
    expect(server.push.received()).toEqual([])
    expect(await known()).toEqual([(await settings()).pushClientId])
  })

  it('leaves one registration when the answer of the server got lost', async () => {
    await app.enablePush()
    await spend()
    const fetch = globalThis.fetch
    let lost = 0
    vi.stubGlobal('fetch', async (input: unknown, init?: RequestInit) => {
      const answer = await fetch(input as string, init)
      if (input !== '/api/push/subscribe' || lost++) return answer
      throw new TypeError('The network connection was lost')
    })
    browser.renew()
    await app.syncPushOnOpen()
    expect(lost).toBe(1)
    await app.syncPushOnOpen()
    expect(await known()).toEqual([(await settings()).pushClientId])
    await server.setTime(EVENING)
    await server.cron()
    expect(server.push.received()).toEqual([])
  })

  it('turning it off and on again on one day brings nothing a second time', async () => {
    await app.enablePush()
    await server.setTime(EVENING)
    await server.cron()
    expect(server.push.received()).toEqual(['daily'])
    await app.disablePush()
    expect(await known()).toEqual([])
    await server.passTime(MINUTE)
    expect(await app.enablePush()).toEqual({ ok: true })
    await server.passTime(15 * MINUTE)
    await server.cron()
    expect(server.push.received()).toEqual(['daily'])
  })
})

describe('too many requests (429)', () => {
  it('keeps the registration and the waiting “logged today”, and sends it later by itself', async () => {
    await app.enablePush()
    const before = await registration()
    await busyAddress()
    await spend()
    expect(asked.slice(-2).sort()).toEqual(['logged 429', 'update 429'])
    expect(await registration()).toEqual(before)
    expect(browser.storage.get('mt-pending-logged')).toBe(TODAY)
    expect(await known()).toEqual([before.pushClientId])

    await server.passTime(10 * MINUTE)
    await settle()
    expect(asked.slice(-2).sort()).toEqual(['logged 200', 'update 200'])
    expect(browser.storage.has('mt-pending-logged')).toBe(false)
    expect((await settings()).pushClientId).toBe(before.pushClientId)
    await server.setTime(EVENING)
    await server.cron()
    expect(server.push.received()).toEqual([])
  })

  it('a refused registration is tried again later, with the old one in place until then', async () => {
    await app.enablePush()
    const before = (await settings()).pushClientId
    await busyAddress('push/subscribe', 10)
    browser.renew()
    await app.syncPushOnOpen()
    expect(asked.at(-1)).toBe('subscribe 429')
    expect((await settings()).pushClientId).toBe(before)
    expect(await known()).toContain(before)
    await server.passTime(10 * MINUTE)
    await settle()
    const after = (await settings()).pushClientId
    expect(after).not.toBe(before)
    expect(await known()).toContain(after)
    expect(await known()).not.toContain(before)
  })

  it('a day of many entries stays far below the limit', async () => {
    await app.enablePush()
    for (let i = 0; i < 30; i++) await spend()
    expect(asked.filter((a) => a.startsWith('logged'))).toEqual(['logged 200'])
    expect(asked.filter((a) => a.endsWith('429'))).toEqual([])
  })
})

describe('without a connection, or with a server in trouble', () => {
  it('sends what was logged and the new time once the phone is online again', async () => {
    await app.enablePush()
    await online(false)
    await setTime('20:00')
    await app.pushUpdate()
    await spend()
    await online(true)
    expect(browser.storage.has('mt-pending-logged')).toBe(false)
    await server.setTime('2026-10-01T13:05:00Z') // 20:05 the next day
    await server.cron()
    expect(server.push.received()).toEqual(['daily'])
  })

  it('an entry of days ago doesn’t wait forever', async () => {
    await app.enablePush()
    await online(false)
    await spend()
    await server.passTime(5 * DAY)
    await online(true)
    expect(browser.storage.has('mt-pending-logged')).toBe(false)
  })

  it('changes nothing on the phone when the server fails', async () => {
    await app.enablePush()
    const before = await registration()
    asked = []
    server.upstash.before = () => {
      throw Response.json({ error: 'ERR' }, { status: 500 })
    }
    await spend()
    await app.syncPushOnOpen()
    expect([...new Set(asked)].sort()).toEqual(['logged 500', 'update 500'])
    expect(await registration()).toEqual(before)
    expect(browser.storage.get('mt-pending-logged')).toBe(TODAY)
    server.upstash.before = () => undefined
    await server.passTime(HOUR)
    await openApp()
    await app.syncPushOnOpen()
    await settle()
    expect(browser.storage.has('mt-pending-logged')).toBe(false)
  })
})
