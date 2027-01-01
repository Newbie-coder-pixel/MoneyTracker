import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { newSubscription } from './testing/pushService.js'
import { CRON_SECRET, DAY, HOUR, MINUTE, PHONE_IP, SECOND, startServer, VAPID_PRIVATE_KEY, type Endpoint, type TestServer } from './testing/server.js'
import { REDIS_TOKEN, REDIS_URL } from './testing/upstash.js'

/** 21:05 in Jakarta, so a daily reminder of 21:00 is due. */
const EVENING = '2026-09-30T14:05:00Z'
const TODAY = '2026-09-30'
const UNKNOWN = '00000000-0000-4000-8000-000000000000'

let server: TestServer
beforeEach(async () => {
  server = await startServer(EVENING)
})
afterEach(() => server.stop())

async function restart(now: string, env: Record<string, string | undefined> = {}) {
  await server.stop()
  server = await startServer(now, env)
}

const registration = (details: Record<string, unknown> = {}) => ({ subscription: newSubscription(), time: '21:00', timezone: 'Asia/Jakarta', lang: 'id', dues: [], ...details })
const registered = async () => ((await server.redis('SMEMBERS', 'mt:clients')) as string[]).sort()
/** What a phone hears that asks whether the server still knows it. */
const known = async (id: string) => (await server.post('push/update', { pushClientId: id }, { 'x-forwarded-for': '198.51.100.99' })).status === 200

/** Every endpoint of the app with a request that works. */
const requests = (id: string): [Endpoint, unknown][] => [
  ['push/key', undefined],
  ['push/status', undefined],
  ['push/update', { pushClientId: id, time: '21:00' }],
  ['push/logged', { pushClientId: id, date: TODAY }],
  ['push/test', { pushClientId: id }],
  ['push/subscribe', registration({ replaceClientId: id })],
  ['push/unsubscribe', { pushClientId: id }],
]

describe('key', () => {
  it('gives the public key', async () => {
    expect(await server.call('push/key')).toMatchObject({ status: 200, body: { publicKey: 'made-up-public-key' } })
  })

  it('names the settings that are missing, never their values', async () => {
    await restart(EVENING, { VAPID_PRIVATE_KEY: undefined, UPSTASH_REDIS_REST_TOKEN: undefined })
    const answer = await server.call('push/key')
    expect(answer).toMatchObject({ status: 503, body: { missing: ['VAPID_PRIVATE_KEY', 'UPSTASH_REDIS_REST_TOKEN'] } })
    expect(answer.text).not.toContain(REDIS_URL)
  })

  it('works with the names the Vercel Marketplace gives', async () => {
    await restart(EVENING, { UPSTASH_REDIS_REST_URL: undefined, UPSTASH_REDIS_REST_TOKEN: undefined, KV_REST_API_URL: REDIS_URL, KV_REST_API_TOKEN: REDIS_TOKEN })
    expect((await server.call('push/key')).status).toBe(200)
    await server.register()
    expect(await server.cron()).toMatchObject({ status: 200, body: { sent: 1 } })
  })
})

describe('subscribe', () => {
  it('stores what the reminders need and nothing else', async () => {
    const phone = await server.register({ time: '20:15', lang: 'en', dues: [{ date: '2026-10-01', kind: 'bill', amount: 250000, name: 'Kos' }], balance: 1, note: 'x' })
    const record = JSON.parse((await server.redis('GET', `mt:client:${phone.id}`)) as string) as Record<string, unknown>
    expect(record).toMatchObject({ subscription: phone.subscription, time: '20:15', timezone: 'Asia/Jakarta', lang: 'en', dues: [{ date: '2026-10-01', kind: 'bill' }] })
    expect(Object.keys(record).sort()).toEqual(['createdAt', 'dues', 'lang', 'sentDues', 'subscription', 'time', 'timezone', 'updatedAt'])
    expect(JSON.stringify(record)).not.toMatch(/250000|Kos|balance|note/)
    expect(await server.redis('TTL', `mt:client:${phone.id}`)).toBe((90 * DAY) / SECOND)
  })

  it.each([
    ['no body', '', 'Body tidak valid'],
    ['a broken body', '{"subscription":', 'Body tidak valid'],
    ['no subscription', registration({ subscription: undefined }), 'Subscription tidak valid'],
    ['an address that is no push service', registration({ subscription: { ...newSubscription(), endpoint: 'https://example.com/x' } }), 'Subscription tidak valid'],
    ...['https://evil.example;.push.apple.com/x', 'https://someone%@web.push.apple.com/x', 'https://web.push.apple.com:8443/x', 'http://web.push.apple.com/x'].map(
      (endpoint): [string, unknown, string] => [endpoint, registration({ subscription: { ...newSubscription(), endpoint } }), 'Subscription tidak valid'],
    ),
    ['keys no push can be made with', registration({ subscription: { ...newSubscription(), keys: { p256dh: 'AAAA', auth: 'AAAA' } } }), 'Subscription tidak valid'],
    ['a key that is no point on the curve', registration({ subscription: { ...newSubscription(), keys: { ...newSubscription().keys, p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString('base64url') } } }), 'Subscription tidak valid'],
    ['an odd time', registration({ time: '25:00' }), 'Jam tidak valid'],
    ['an odd time zone', registration({ timezone: 'Mars/Olympus' }), 'Zona waktu tidak valid'],
    ['an odd language', registration({ lang: 'xx' }), 'Bahasa tidak valid'],
  ])('refuses %s', async (_what, body, message) => {
    expect(await server.post('push/subscribe', body)).toMatchObject({ status: 400, body: { error: message } })
    expect(await registered()).toEqual([])
  })

  it('takes the place of the old registration', async () => {
    const old = await server.register()
    const next = await server.register({ replaceClientId: old.id })
    expect(await registered()).toEqual([next.id])
    expect(await known(old.id)).toBe(false)
    await server.cron()
    expect(server.push.received(old.endpoint)).toEqual([])
    expect(server.push.received(next.endpoint)).toEqual(['daily'])
  })

  it('leaves the old registration as it was when the new one can’t be stored', async () => {
    const old = await server.register()
    server.upstash.before = (commands) => {
      if (commands.some(([name]) => name.toUpperCase() === 'SET')) throw new TypeError('fetch failed')
    }
    const { result } = await server.timed(server.post('push/subscribe', registration({ replaceClientId: old.id })), MINUTE)
    expect(result.status).toBe(500)
    server.upstash.before = () => undefined
    expect(await known(old.id)).toBe(true)
    await server.cron()
    expect(server.push.received(old.endpoint)).toEqual(['daily'])
  })

  describe('with a full list', () => {
    beforeEach(async () => {
      for (let i = 0; i < 50; i++) await server.registeredLongAgo()
    })

    it('refuses another phone and touches nobody', async () => {
      const before = await registered()
      expect(await server.post('push/subscribe', registration())).toMatchObject({ status: 409, body: { error: 'Batas perangkat tercapai' } })
      expect(await registered()).toEqual(before)
    })

    it('still replaces a registration, by its id or by its address', async () => {
      const [first, second] = await registered()
      const byId = await server.register({ replaceClientId: first })
      const { subscription } = JSON.parse((await server.redis('GET', `mt:client:${second}`)) as string) as { subscription: never }
      const byAddress = await server.register({ subscription })
      const now = await registered()
      expect(now).toHaveLength(50)
      expect(now).toEqual(expect.arrayContaining([byId.id, byAddress.id]))
      expect(now).not.toContain(first)
      expect(now).not.toContain(second)
    })

    it('does not count what is gone already', async () => {
      const [gone] = await registered()
      await server.redis('DEL', `mt:client:${gone}`)
      const phone = await server.register()
      const now = await registered()
      expect(now).toHaveLength(50)
      expect(now).toContain(phone.id)
      expect(now).not.toContain(gone)
    })
  })

  describe('takes over what was done today', () => {
    it('a reminder that was sent', async () => {
      const old = await server.register({ dues: [{ date: '2026-10-01', kind: 'bill' }] })
      await server.cron()
      const next = await server.register({ replaceClientId: old.id, dues: [{ date: '2026-10-01', kind: 'bill' }] })
      await server.passTime(15 * MINUTE)
      await server.cron()
      expect(server.push.received(next.endpoint)).toEqual([])
      await server.passTime(DAY)
      await server.cron()
      expect(server.push.received(next.endpoint).sort()).toEqual(['bill', 'daily'])
    })

    it('“logged today”', async () => {
      const old = await server.register()
      await server.post('push/logged', { pushClientId: old.id, date: TODAY })
      await server.register({ replaceClientId: old.id })
      await server.cron()
      expect(server.push.received()).toEqual([])
    })

    it('from a registration that is found by its address, also one of an older release', async () => {
      const dues = [{ date: '2026-10-01', kind: 'bill' }, { date: '2026-10-03', kind: 'credit' }]
      const sent = await server.registeredLongAgo({ dues, lastDailySent: TODAY, sentDues: ['2026-10-01:1:bill'] })
      await server.register({ subscription: sent.subscription, dues })
      const logged = await server.registeredLongAgo({ lastLogged: TODAY })
      await server.register({ subscription: logged.subscription })
      const both = await server.registeredLongAgo()
      await server.post('push/logged', { pushClientId: both.id, date: TODAY })
      await server.register({ subscription: both.subscription })
      expect(await registered()).toHaveLength(3)
      await server.cron()
      expect(server.push.received()).toEqual(['credit'])
    })

    it('from both, when the phone’s id and its address lead to different registrations', async () => {
      const dues = [{ date: '2026-10-01', kind: 'bill' }, { date: '2026-10-03', kind: 'credit' }]
      const byId = await server.registeredLongAgo({ lastLogged: TODAY })
      const byAddress = await server.registeredLongAgo({ time: '23:00', dues, sentDues: ['2026-10-03:3:credit'] })
      await server.cron()
      expect(server.push.received()).toEqual(['bill'])
      const next = await server.register({ subscription: byAddress.subscription, replaceClientId: byId.id, dues })
      expect(await registered()).toEqual([next.id])
      await server.passTime(15 * MINUTE)
      await server.cron()
      expect(server.push.received()).toEqual(['bill'])
    })

    it('from one that is gone already, as the phone still knows its id', async () => {
      const old = await server.register()
      await server.cron()
      await server.post('push/unsubscribe', { pushClientId: old.id })
      await server.register({ replaceClientId: old.id })
      await server.passTime(15 * MINUTE)
      await server.cron()
      expect(server.push.received()).toEqual(['daily'])
    })

    it('while a run is sending to the old one', async () => {
      const old = await server.register()
      server.push.answer = async () => {
        server.push.answer = () => 201
        await server.register({ replaceClientId: old.id, subscription: old.subscription })
        await server.cron()
        return 201
      }
      await server.cron()
      await server.passTime(15 * MINUTE)
      await server.cron()
      expect(server.push.tried).toHaveLength(1)
    })

    it('but with another time there is a reminder today, as with a changed time', async () => {
      const old = await server.register()
      await server.cron()
      await server.post('push/update', { pushClientId: old.id, time: '20:00' })
      await server.passTime(15 * MINUTE)
      await server.cron()
      expect(server.push.received()).toHaveLength(2)
      await server.register({ replaceClientId: old.id, time: '21:00' })
      await server.passTime(15 * MINUTE)
      await server.cron()
      expect(server.push.received()).toHaveLength(3)
    })
  })
})

describe('update', () => {
  it('changes only what it is given', async () => {
    const phone = await server.register({ dues: [{ date: '2026-10-01', kind: 'bill' }] })
    expect(await server.post('push/update', { pushClientId: phone.id, lang: 'en' })).toMatchObject({ status: 200, body: { ok: true } })
    await server.cron()
    expect(server.push.accepted.map((p) => p.title).sort()).toEqual(['Money Tracker', 'Recurring bill'])
  })

  it.each([
    [{ time: '9' }, 'Jam tidak valid'],
    [{ timezone: 'x' }, 'Zona waktu tidak valid'],
    [{ lang: 'xx' }, 'Bahasa tidak valid'],
  ])('refuses %o and changes nothing', async (wrong, message) => {
    const phone = await server.register()
    const before = await server.redis('GET', `mt:client:${phone.id}`)
    expect(await server.post('push/update', { pushClientId: phone.id, dues: [{ date: TODAY, kind: 'bill' }], ...wrong })).toMatchObject({ status: 400, body: { error: message } })
    expect(await server.redis('GET', `mt:client:${phone.id}`)).toBe(before)
  })

  it('tells a phone the server doesn’t know to register again', async () => {
    expect(await server.post('push/update', { pushClientId: UNKNOWN, time: '21:00' })).toMatchObject({ status: 404, body: { error: 'Tidak terdaftar' } })
    expect((await server.post('push/update', { pushClientId: 'x' })).status).toBe(400)
    const broken = crypto.randomUUID()
    await server.redis('SET', `mt:client:${broken}`, '{"time":')
    expect((await server.post('push/update', { pushClientId: broken, time: '21:00' })).status).toBe(404)
  })

  it('a new time brings a reminder today, also when it is set back', async () => {
    const phone = await server.register()
    await server.cron()
    for (const time of ['21:10', '21:00', '21:10']) {
      await server.post('push/update', { pushClientId: phone.id, time })
      await server.passTime(15 * MINUTE)
      await server.cron()
      await server.passTime(MINUTE)
      await server.cron()
    }
    expect(server.push.received()).toHaveLength(4)
    await server.post('push/update', { pushClientId: phone.id, time: '21:10' }) // the same again
    await server.cron()
    expect(server.push.received()).toHaveLength(4)
  })

  it('does not bring back a registration that was removed meanwhile', async () => {
    const phone = await server.register()
    let removed = false
    server.upstash.after = async (commands) => {
      if (removed || !commands.some(([name, key]) => name.toUpperCase().endsWith('GET') && key === `mt:client:${phone.id}`)) return
      removed = true
      await server.post('push/unsubscribe', { pushClientId: phone.id })
    }
    expect((await server.post('push/update', { pushClientId: phone.id, time: '20:00' })).status).toBe(404)
    expect(removed).toBe(true)
    expect(await server.redis('GET', `mt:client:${phone.id}`)).toBeNull()
  })

  it('and “logged today” at the same moment both count', async () => {
    const phone = await server.register()
    await Promise.all([
      server.post('push/update', { pushClientId: phone.id, time: '20:00', dues: [{ date: '2026-10-01', kind: 'bill' }] }),
      server.post('push/logged', { pushClientId: phone.id, date: TODAY }),
    ])
    await server.cron()
    expect(server.push.received()).toEqual(['bill'])
  })
})

describe('logged', () => {
  it('stops the daily reminder of that date only', async () => {
    const phone = await server.register()
    expect(await server.post('push/logged', { pushClientId: phone.id, date: TODAY })).toMatchObject({ status: 200, body: { ok: true } })
    await server.cron()
    expect(server.push.received()).toEqual([])
    await server.passTime(DAY)
    await server.cron()
    expect(server.push.received()).toEqual(['daily'])
  })

  it('a date in the future by mistake doesn’t swallow the next days', async () => {
    const phone = await server.register()
    expect((await server.post('push/logged', { pushClientId: phone.id, date: '2030-01-01' })).status).toBe(200)
    expect((await server.post('push/logged', { pushClientId: phone.id, date: TODAY })).status).toBe(200)
    await server.cron()
    expect(server.push.received()).toEqual([])
  })

  it('stores nothing for a date that is nobody’s today', async () => {
    const phone = await server.register()
    for (const date of ['2026-09-28', '2026-10-02', '9999-12-31']) {
      expect((await server.post('push/logged', { pushClientId: phone.id, date })).status).toBe(200)
    }
    expect(((await server.redis('KEYS', '*')) as string[]).filter((key) => key.startsWith('mt:day:'))).toEqual([])
  })

  it('refuses what it doesn’t know', async () => {
    expect((await server.post('push/logged', { pushClientId: UNKNOWN, date: TODAY })).status).toBe(404)
    const phone = await server.register()
    for (const date of ['today', '2026-02-31', '9999-99-99', undefined]) {
      expect((await server.post('push/logged', { pushClientId: phone.id, date })).status).toBe(400)
    }
    expect((await server.post('push/logged', '[]')).status).toBe(400)
  })
})

describe('test', () => {
  it('sends one at once, in the language of the phone', async () => {
    const phone = await server.register({ lang: 'en' })
    expect(await server.post('push/test', { pushClientId: phone.id })).toMatchObject({ status: 200, body: { ok: true } })
    expect(server.push.accepted).toMatchObject([{ endpoint: phone.endpoint, kind: 'test', body: 'Test notification worked. Daily reminders will look like this.' }])
  })

  it('says when it failed, and removes a registration that is gone', async () => {
    const phone = await server.register()
    server.push.answer = () => 500
    expect(await server.post('push/test', { pushClientId: phone.id })).toMatchObject({ status: 502, body: { error: 'Gagal mengirim' } })
    expect(await known(phone.id)).toBe(true)
    server.push.answer = () => 404
    expect(await server.post('push/test', { pushClientId: phone.id })).toMatchObject({ status: 410, body: { error: 'Subscription kedaluwarsa' } })
    expect(await registered()).toEqual([])
    expect((await server.post('push/test', { pushClientId: phone.id })).status).toBe(404)
    expect((await server.post('push/test', { pushClientId: 1 })).status).toBe(400)
  })

  it('does not wait for a push service that hangs', async () => {
    const phone = await server.register()
    server.push.answer = () => new Promise(() => {})
    const { result } = await server.timed(server.post('push/test', { pushClientId: phone.id }), 10 * SECOND)
    expect(result.status).toBe(502)
  })
})

describe('unsubscribe', () => {
  it('removes the registration', async () => {
    const phone = await server.register()
    expect(await server.post('push/unsubscribe', { pushClientId: phone.id })).toMatchObject({ status: 200, body: { ok: true } })
    expect(await registered()).toEqual([])
    await server.cron()
    expect(server.push.received()).toEqual([])
    expect((await server.post('push/unsubscribe', { pushClientId: phone.id })).status).toBe(200)
    expect((await server.post('push/unsubscribe', {})).status).toBe(400)
  })
})

describe('status', () => {
  it('says when the scheduler last finished, by the clock of the server', async () => {
    expect(await server.call('push/status')).toMatchObject({ status: 200, body: { lastRun: null, now: Date.now() } })
    await server.cron()
    const ran = Date.now()
    await server.passTime(3 * HOUR)
    expect(await server.call('push/status')).toMatchObject({ status: 200, body: { lastRun: ran, now: ran + 3 * HOUR } })
  })
})

describe('limit per address (PRD §7.1)', () => {
  const from = (ip: string) => ({ 'x-forwarded-for': ip })

  it.each(['push/key', 'push/status', 'push/update', 'push/logged', 'push/test', 'push/unsubscribe'] as const)('%s: 60 in ten minutes', async (endpoint) => {
    const phone = await server.register()
    const body = requests(phone.id).find(([name]) => name === endpoint)![1]
    for (let i = 0; i < 60; i++) expect((await server.call(endpoint, { body, headers: from('198.51.100.1') })).status).toBe(200)
    const refused = await server.call(endpoint, { body, headers: from('198.51.100.1') })
    expect(refused).toMatchObject({ status: 429, body: { error: 'Terlalu banyak permintaan. Coba lagi beberapa menit lagi.' } })
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(Number(refused.headers.get('retry-after'))).toBeLessThanOrEqual(600)
    expect((await server.call(endpoint, { body, headers: from('198.51.100.2') })).status).toBe(200)
  })

  it('counts them together, and lets the address in again after “Retry-After”', async () => {
    const phone = await server.register()
    for (let i = 0; i < 20; i++) {
      await server.call('push/key')
      await server.call('push/status')
      await server.post('push/logged', { pushClientId: phone.id, date: TODAY })
    }
    const refused = await server.post('push/update', { pushClientId: phone.id, lang: 'en' })
    expect(refused.status).toBe(429)
    await server.passTime(Number(refused.headers.get('retry-after')) * SECOND)
    expect((await server.post('push/update', { pushClientId: phone.id, lang: 'en' })).status).toBe(200)
  })

  it('registering: 10 in ten minutes, in the language of the phone', async () => {
    for (let i = 0; i < 10; i++) await server.register()
    expect(await server.post('push/subscribe', registration({ lang: 'en' }))).toMatchObject({ status: 429, body: { error: 'Too many requests. Try again in a few minutes.' } })
    expect(await registered()).toHaveLength(10)
  })

  it('a made-up header of the caller changes nothing', async () => {
    const statuses = []
    for (let i = 0; i < 61; i++) {
      const fake = `10.0.0.${i}`
      const headers = { 'x-real-ip': fake, 'x-vercel-forwarded-for': fake, 'cf-connecting-ip': fake, 'true-client-ip': fake, forwarded: `for=${fake}`, 'x-client-ip': fake }
      statuses.push((await server.call('push/key', { headers })).status)
    }
    expect(statuses.filter((s) => s === 429)).toHaveLength(1)
  })

  it('nor does one that Vercel would only add its own address to', async () => {
    const statuses = []
    for (let i = 0; i < 61; i++) statuses.push((await server.call('push/key', { headers: from(`10.0.0.${i}, ${PHONE_IP}`) })).status)
    expect(statuses.filter((s) => s === 429)).toHaveLength(1)
  })

  it('never stores an address that can be read, and forgets the counter', async () => {
    await server.call('push/key')
    await server.register()
    const counters = ((await server.redis('KEYS', '*')) as string[]).filter((key) => key.startsWith('mt:rate:'))
    expect(counters).toHaveLength(2)
    for (const key of counters) expect(Number(await server.redis('TTL', key))).toBeLessThanOrEqual(600)
    const everything = JSON.stringify(server.upstash.requests)
    expect(everything).not.toContain(PHONE_IP)
    expect(everything).not.toContain(Buffer.from(PHONE_IP).toString('base64').slice(0, 12))
    await server.passTime(10 * MINUTE)
    expect(((await server.redis('KEYS', '*')) as string[]).filter((key) => key.startsWith('mt:rate:'))).toEqual([])
  })

  it('an address over the limit costs the database nothing more', async () => {
    for (let i = 0; i < 61; i++) await server.call('push/key')
    const before = server.upstash.requests.length
    for (let i = 0; i < 100; i++) expect((await server.call('push/key')).status).toBe(429)
    expect(server.upstash.requests.length).toBe(before)
  })

  it('leaves the scheduler alone', async () => {
    await server.register()
    for (let i = 0; i < 61; i++) await server.call('push/key')
    expect((await server.call('push/key')).status).toBe(429)
    for (let i = 0; i < 70; i++) expect((await server.cron()).status).toBe(200)
  })

  it('a counter that can’t be stored keeps nobody out', async () => {
    server.upstash.before = (commands) => {
      if (commands.flat().some((word) => word.startsWith('mt:rate:'))) throw new TypeError('fetch failed')
    }
    const { result } = await server.timed(server.call('push/key'), 10 * SECOND)
    expect(result.status).toBe(200)
  })
})

describe('when something fails', () => {
  const ENDPOINTS_WITH_DATA = ['push/status', 'push/update', 'push/logged', 'push/test', 'push/subscribe', 'push/unsubscribe'] as const

  it.each(ENDPOINTS_WITH_DATA)('%s says nothing about the inside of the server', async (endpoint) => {
    const phone = await server.register()
    const body = requests(phone.id).find(([name]) => name === endpoint)![1]
    for (const trouble of [
      () => {
        throw new TypeError(`connect ECONNREFUSED ${REDIS_URL}`)
      },
      () => new Promise(() => {}),
      () => {
        throw Response.json({ error: 'ERR max requests limit exceeded' }, { status: 429 })
      },
    ]) {
      server.upstash.before = trouble
      const { result } = await server.timed(server.call(endpoint, { body }), 20 * SECOND)
      expect(result).toMatchObject({ status: 500, body: { error: 'Server sedang bermasalah. Coba lagi nanti.' } })
      expect(Object.keys(result.body)).toEqual(['error'])
    }
    expect(server.log.length).toBeGreaterThan(0)
    for (const secret of [REDIS_TOKEN, VAPID_PRIVATE_KEY, CRON_SECRET, PHONE_IP, phone.id, phone.endpoint]) expect(server.log.join('\n')).not.toContain(secret)
  })

  it('says it in the language of the phone', async () => {
    server.upstash.before = () => new Promise(() => {})
    const { result } = await server.timed(server.post('push/subscribe', registration({ lang: 'en' })), 20 * SECOND)
    expect(result.body).toEqual({ error: 'The server has a problem. Try again later.' })
  })

  it('a refusal of the database stays inside too', async () => {
    const phone = await server.register()
    await server.redis('DEL', 'mt:clients')
    await server.redis('SET', 'mt:clients', 'not a set')
    const answer = await server.post('push/subscribe', registration({ replaceClientId: phone.id }))
    expect(answer).toMatchObject({ status: 500, body: { error: 'Server sedang bermasalah. Coba lagi nanti.' } })
    expect(server.log.join('\n')).toContain('WRONGTYPE')
  })
})

describe('the previous version of the app (phones update later)', () => {
  it('can do everything it did', async () => {
    const subscription = newSubscription()
    const key = await server.call('push/key')
    expect(key.body).toEqual({ publicKey: 'made-up-public-key' })

    // The requests of the release before this one, as they are.
    const first = await server.post('push/subscribe', { subscription, time: '21:00', timezone: 'Asia/Jakarta', lang: 'id', dues: [{ date: '2026-10-01', kind: 'bill' }] })
    expect(first).toMatchObject({ status: 201, body: { pushClientId: expect.stringMatching(/^[0-9a-f-]{36}$/) as string } })
    const second = await server.post('push/subscribe', { subscription, time: '21:00', timezone: 'Asia/Jakarta', lang: 'id', dues: [], replaceClientId: first.body.pushClientId })
    expect(second.status).toBe(201)
    const pushClientId = second.body.pushClientId as string
    expect(await server.post('push/update', { pushClientId, time: '20:00', timezone: 'Asia/Jakarta', lang: 'id', dues: [] })).toMatchObject({ status: 200, body: { ok: true } })
    expect(await server.post('push/logged', { pushClientId, date: TODAY })).toMatchObject({ status: 200, body: { ok: true } })
    expect(await server.post('push/test', { pushClientId })).toMatchObject({ status: 200, body: { ok: true } })
    expect(await server.post('push/unsubscribe', { pushClientId })).toMatchObject({ status: 200, body: { ok: true } })
    expect((await server.post('push/update', { pushClientId, time: '20:00' })).status).toBe(404)
    expect((await server.post('push/logged', { pushClientId, date: TODAY })).status).toBe(404)
  })

  it('and one from before there was a language', async () => {
    const answer = await server.post('push/subscribe', { subscription: newSubscription(), time: '21:00', timezone: 'Asia/Jakarta', dues: [] })
    expect(answer.status).toBe(201)
    await server.cron()
    expect(server.push.accepted).toMatchObject([{ body: 'Sudah catat pengeluaran hari ini?' }])
  })
})
