import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newSubscription } from './testing/pushService.js'
import { CRON_SECRET, DAY, HOUR, MINUTE, SECOND, startServer, VAPID_PRIVATE_KEY, type TestServer } from './testing/server.js'
import { REDIS_TOKEN, REDIS_URL } from './testing/upstash.js'

/** 21:05 in Jakarta, so a daily reminder of 21:00 is due. */
const EVENING = '2026-09-30T14:05:00Z'
/** 09:05 in Jakarta: due dates are sent from 08:00. */
const MORNING = '2026-09-30T02:05:00Z'
const never = () => new Promise<never>(() => {})

let server: TestServer
beforeEach(async () => {
  server = await startServer(EVENING)
})
afterEach(() => server.stop())

const lastRun = async () => (await server.call('push/status')).body.lastRun

/** Starts again at another moment. */
async function at(now: string) {
  await server.stop()
  server = await startServer(now)
}

describe('who may call it', () => {
  it('refuses a wrong secret, a longer or shorter one, and none at all', async () => {
    await server.register()
    for (const secret of ['wrong', `${CRON_SECRET}x`, CRON_SECRET.slice(0, -1), '', CRON_SECRET.toUpperCase()]) {
      expect((await server.cron(secret)).status).toBe(401)
    }
    expect((await server.call('cron/reminders')).status).toBe(401)
    expect((await server.call('cron/reminders', { headers: { authorization: CRON_SECRET } })).status).toBe(401)
    expect(server.push.tried).toEqual([])
    expect(await lastRun()).toBeNull()
  })

  it('names what is missing in the settings of the server, and nothing else', async () => {
    await server.stop()
    server = await startServer(EVENING, { CRON_SECRET: undefined, VAPID_PRIVATE_KEY: undefined })
    const answer = await server.cron()
    expect(answer.status).toBe(503)
    expect(answer.body.missing).toEqual(['VAPID_PRIVATE_KEY', 'CRON_SECRET'])
    expect(answer.text).not.toContain(REDIS_TOKEN)
  })
})

describe('a reminder counts as sent only after its own push was taken (FR-8.4)', () => {
  it('sends the daily reminder once', async () => {
    await server.register()
    expect(await server.cron()).toMatchObject({ status: 200, body: { sent: 1, failed: 0 } })
    await server.passTime(15 * MINUTE)
    expect(await server.cron()).toMatchObject({ status: 200, body: { sent: 0 } })
    expect(server.push.received()).toEqual(['daily'])
    await server.passTime(DAY)
    await server.cron()
    expect(server.push.received()).toEqual(['daily', 'daily'])
  })

  it('tries one that failed again in the next run of the same day', async () => {
    await server.register()
    for (const status of [500, 429, 403]) {
      server.push.answer = () => status
      await server.cron()
      await server.passTime(15 * MINUTE)
    }
    expect(server.push.received()).toEqual([])
    server.push.answer = () => 201
    await server.cron()
    expect(server.push.received()).toEqual(['daily'])
    await server.passTime(15 * MINUTE)
    await server.cron()
    expect(server.push.received()).toEqual(['daily'])
  })

  it('does not send yesterday’s reminder after midnight', async () => {
    await server.register()
    server.push.answer = () => 500
    await server.setTime('2026-09-30T16:50:00Z') // 23:50
    await server.cron()
    server.push.answer = () => 201
    await server.passTime(15 * MINUTE)
    await server.cron()
    expect(server.push.received()).toEqual([])
  })

  it('repeats only the one that failed when a phone has several', async () => {
    await at(MORNING)
    await server.register({ time: '09:00', dues: [{ date: '2026-10-01', kind: 'bill' }, { date: '2026-10-03', kind: 'credit' }] })
    server.push.answer = (push) => (push.kind === 'bill' ? 500 : 201)
    expect(await server.cron()).toMatchObject({ status: 200, body: { sent: 2, failed: 1 } })
    server.push.answer = () => 201
    await server.passTime(15 * MINUTE)
    await server.cron()
    expect(server.push.received().sort()).toEqual(['bill', 'credit', 'daily'])
  })

  it('sends a due date on its days from 08:00, each once', async () => {
    await at('2026-09-29T17:05:00Z') // 30 Sep, 00:05
    await server.register({ time: '23:59', dues: [{ date: '2026-10-01', kind: 'bill' }, { date: '2026-10-03', kind: 'credit' }] })
    const received: Record<string, string[]> = {}
    for (let hour = 0; hour < 5 * 24; hour++) {
      const local = new Date(Date.now() + 7 * HOUR).toISOString()
      const before = server.push.accepted.length
      await server.cron()
      const now = server.push.accepted.slice(before).filter((p) => p.kind !== 'daily')
      if (now.length) received[local.slice(0, 13)] = now.map((p) => p.body.slice(0, p.body.indexOf('.')))
      await server.passTime(HOUR)
    }
    expect(received).toEqual({
      '2026-09-30T08': ['Jatuh tempo besok', 'Jatuh tempo 3 hari lagi'],
      '2026-10-01T08': ['Jatuh tempo hari ini'],
      '2026-10-03T08': ['Jatuh tempo hari ini'],
    })
  })

  it('removes a registration the push service no longer knows', async () => {
    const [gone, other] = [await server.register(), await server.register()]
    server.push.answer = (push) => (push.endpoint === gone.endpoint ? 410 : 201)
    expect(await server.cron()).toMatchObject({ status: 200, body: { sent: 1, removed: 1, failed: 0 } })
    expect((await server.post('push/update', { pushClientId: gone.id })).status).toBe(404)
    expect((await server.post('push/update', { pushClientId: other.id })).status).toBe(200)
    expect(await server.redis('SMEMBERS', 'mt:clients')).toEqual([other.id])
  })
})

describe('a phone that changes something during a run', () => {
  it('keeps its new time', async () => {
    const phone = await server.register()
    server.push.answer = async () => {
      await server.post('push/update', { pushClientId: phone.id, time: '22:00', timezone: 'Asia/Jakarta', lang: 'id', dues: [] })
      return 201
    }
    await server.cron()
    server.push.answer = () => 201
    await server.setTime('2026-10-01T14:05:00Z') // 21:05 the next day
    await server.cron()
    expect(server.push.received()).toHaveLength(1)
    await server.passTime(HOUR)
    await server.cron()
    expect(server.push.received()).toHaveLength(2)
  })

  it('keeps its new due dates', async () => {
    await at(MORNING)
    const phone = await server.register({ dues: [{ date: '2026-10-01', kind: 'bill' }] })
    server.push.answer = async () => {
      await server.post('push/update', { pushClientId: phone.id, dues: [] }) // the bill was paid
      return 201
    }
    await server.cron()
    server.push.answer = () => 201
    await server.passTime(DAY)
    await server.cron()
    expect(server.push.received()).toEqual(['bill'])
  })

  it('keeps its “logged today”', async () => {
    await at(MORNING)
    const phone = await server.register({ dues: [{ date: '2026-10-01', kind: 'bill' }] })
    server.push.answer = async () => {
      await server.post('push/logged', { pushClientId: phone.id, date: '2026-09-30' })
      return 201
    }
    await server.cron()
    await server.setTime(EVENING)
    await server.cron()
    expect(server.push.received()).toEqual(['bill'])
  })

  it('gets no daily reminder when it logged something a moment before the push', async () => {
    const phone = await server.register()
    let asked = false
    server.upstash.after = async (commands) => {
      if (asked || !commands.flat().includes(`mt:client:${phone.id}`)) return
      asked = true // the run has read the registration just now
      await server.post('push/logged', { pushClientId: phone.id, date: '2026-09-30' })
    }
    expect((await server.cron()).status).toBe(200)
    expect(asked).toBe(true)
    expect(server.push.tried).toEqual([])
  })
})

describe('two schedulers', () => {
  it('send a reminder once when they call at the same moment', async () => {
    await server.register({ dues: [{ date: '2026-10-01', kind: 'bill' }] })
    await server.register()
    const runs = await Promise.all([server.cron(), server.cron(), server.cron()])
    expect(runs.map((r) => r.status)).toEqual([200, 200, 200])
    expect(server.push.tried.map((p) => p.kind).sort()).toEqual(['bill', 'daily', 'daily'])
  })

  it('send it once when the second one calls while the first is still waiting for the push service', async () => {
    await server.register()
    let take = (_status: number) => {}
    server.push.answer = () => new Promise((resolve) => (take = resolve))
    const first = server.cron()
    await server.until(() => server.push.tried.length === 1)
    expect(await server.cron()).toMatchObject({ status: 200, body: { sent: 0, failed: 0 } })
    take(201)
    expect(await first).toMatchObject({ status: 200, body: { sent: 1 } })
    await server.cron()
    expect(server.push.tried).toHaveLength(1)
  })

  it('are not seen where there is only one, whose reservation was stored but not answered', async () => {
    await server.register()
    let lost = false
    server.upstash.after = (commands) => {
      if (lost || !commands.flat().some((word) => word.startsWith('mt:claim:'))) return
      lost = true
      throw new TypeError('the connection broke off')
    }
    const { result } = await server.timed(server.cron(), 25 * SECOND)
    expect(lost).toBe(true)
    expect(result).toMatchObject({ status: 200, body: { sent: 1 } })
  })

  it('wait a minute, not longer, for a run that broke off', async () => {
    await server.register()
    server.push.answer = never
    void server.cron()
    await server.until(() => server.push.tried.length === 1)
    server.push.answer = () => 201
    await server.passTime(30 * SECOND)
    await server.cron()
    expect(server.push.received()).toEqual([])
    await server.passTime(31 * SECOND)
    await server.cron()
    expect(server.push.received()).toEqual(['daily'])
  })
})

describe('one bad registration or a slow service does not stop the others', () => {
  it('skips registrations that can’t be read, without calling that a failed run', async () => {
    const fine = await server.register()
    const broken = {
      nothing: {},
      'no time': { subscription: newSubscription(), timezone: 'Asia/Jakarta', dues: [], sentDues: [] },
      'odd time zone': { subscription: newSubscription(), time: '21:00', timezone: 'Mars/Olympus', dues: [], sentDues: [] },
      'half a key': { subscription: { ...newSubscription(), keys: { p256dh: 'AAAA', auth: 'AAAA' } }, time: '21:00', timezone: 'Asia/Jakarta', dues: [], sentDues: [] },
      'another address': { subscription: { ...newSubscription(), endpoint: 'https://example.com/push' }, time: '21:00', timezone: 'Asia/Jakarta', dues: [], sentDues: [] },
      list: [1, 2],
      'a text': 'hello',
    }
    for (const record of Object.values(broken)) {
      const id = crypto.randomUUID()
      await server.redis('SET', `mt:client:${id}`, JSON.stringify(record))
      await server.redis('SADD', 'mt:clients', id)
    }
    const cut = crypto.randomUUID()
    await server.redis('SET', `mt:client:${cut}`, '{"subscription":{"endp')
    await server.redis('SADD', 'mt:clients', cut)
    const late = await server.register()

    expect(await server.cron()).toMatchObject({ status: 200, body: { sent: 2, failed: 0, broken: 8 } })
    expect(server.push.tried.map((p) => p.endpoint).sort()).toEqual([fine.endpoint, late.endpoint].sort())
    expect(await lastRun()).toBe(Date.now())
  })

  it('goes on without a due date that does not exist, also one that is stored already', async () => {
    await at(MORNING)
    const dues = [{ date: '2026-99-99', kind: 'bill' }, { date: '2026-02-30', kind: 'credit' }, { date: '2026-10-01', kind: 'bill' }]
    const stored = await server.registeredLongAgo({ dues, sentDues: ['2026-99-99:1:bill'] })
    const fresh = await server.register({ dues })
    expect(await server.cron()).toMatchObject({ status: 200, body: { sent: 2, failed: 0, broken: 0 } })
    expect(server.push.received(stored.endpoint)).toEqual(['bill'])
    expect(server.push.received(fresh.endpoint)).toEqual(['bill'])
    expect(await lastRun()).toBe(Date.now())
    await server.register({ replaceClientId: stored.id }) // throws unless it gets a new registration
  })

  it('counts a registration as broken when something in it can’t be worked with, and serves the others', async () => {
    vi.doMock('./schedule.js', async (original) => {
      const schedule = await original<typeof import('./schedule.js')>()
      const remindersAt: typeof schedule.remindersAt = (state, now) => {
        if (state.time === '20:59') throw new RangeError('something nobody thought of')
        return schedule.remindersAt(state, now)
      }
      return { ...schedule, remindersAt }
    })
    try {
      await server.register({ time: '20:59' })
      const fine = await server.register()
      expect(await server.cron()).toMatchObject({ status: 200, body: { sent: 1, failed: 0, broken: 1 } })
      expect(server.push.accepted.map((p) => p.endpoint)).toEqual([fine.endpoint])
      expect(await lastRun()).toBe(Date.now())
    } finally {
      vi.doUnmock('./schedule.js')
    }
  })

  it('gives a push that hangs 8 seconds', async () => {
    const [slow, fast] = [await server.register(), await server.register()]
    server.push.answer = (push) => (push.endpoint === slow.endpoint ? never() : 201)
    const { result, took } = await server.timed(server.cron(), 25 * SECOND)
    expect(result).toMatchObject({ status: 200, body: { sent: 1, failed: 1 } })
    expect(took).toBeGreaterThanOrEqual(8 * SECOND)
    expect(took).toBeLessThan(9 * SECOND)
    expect(server.push.received(fast.endpoint)).toEqual(['daily'])
  })

  it('answers within 25 seconds when nothing answers any push', async () => {
    for (let i = 0; i < 50; i++) await server.registeredLongAgo({ dues: [{ date: '2026-10-01', kind: 'bill' }] })
    server.push.answer = never
    const { result } = await server.timed(server.cron(), 25 * SECOND)
    expect(result).toMatchObject({ status: 502, body: { sent: 0, failed: 100 } })
  })

  it('waits for the others when something of one phone can’t be stored', async () => {
    const [bad, fine] = [await server.register(), await server.register()]
    server.upstash.before = (commands) => {
      if (commands.flat().some((word) => word.startsWith(`mt:claim:${bad.id.slice(0, 18)}`))) throw Response.json({ error: 'ERR' }, { status: 500 })
    }
    server.push.answer = () => new Promise((resolve) => setTimeout(() => resolve(201), 5 * SECOND))
    const { result, took } = await server.timed(server.cron(), 25 * SECOND)
    expect(result).toMatchObject({ status: 500, body: { sent: 1 } })
    expect(took).toBeGreaterThanOrEqual(5 * SECOND)
    server.upstash.before = () => undefined
    server.push.answer = () => 201
    await server.passTime(15 * MINUTE)
    expect(await server.cron()).toMatchObject({ status: 200, body: { sent: 1 } })
    expect(server.push.accepted.map((p) => p.endpoint)).toEqual([fine.endpoint, bad.endpoint])
  })

  it.each([
    ['from the start', () => true],
    ['after the registrations were read', (sofar: number) => sofar > 2],
  ])('answers within 25 seconds when the database hangs %s', async (_when, hangs) => {
    await server.register()
    const before = server.upstash.requests.length
    server.upstash.before = () => (hangs(server.upstash.requests.length - before) ? never() : undefined)
    const { result } = await server.timed(server.cron(), 25 * SECOND)
    expect(result.status).toBe(500)
  })

  it('answers within 25 seconds when everything is as slow as it may be, and still stores what was sent', async () => {
    await server.register()
    server.upstash.before = () => new Promise((resolve) => setTimeout(resolve, 3.9 * SECOND))
    server.push.answer = () => new Promise((resolve) => setTimeout(() => resolve(201), 7.9 * SECOND))
    const { result } = await server.timed(server.cron(), 25 * SECOND)
    expect(result).toMatchObject({ status: 500, body: { sent: 1 } })
    server.upstash.before = () => undefined
    await server.passTime(10 * SECOND)
    expect(await lastRun()).toBeNull() // not a run that finished, also not a moment later
    await server.passTime(15 * MINUTE)
    expect(await server.cron()).toMatchObject({ status: 200, body: { sent: 0 } })
    expect(server.push.received()).toEqual(['daily'])
  })
})

describe('what the scheduler hears, and “last ran” (FR-8.12)', () => {
  it('is fine when there was nothing to send', async () => {
    expect(await server.cron()).toMatchObject({ status: 200, body: { ok: true, sent: 0, failed: 0, removed: 0, broken: 0 } })
    expect(await lastRun()).toBe(Date.now())
  })

  it('is an error when every push failed; the run itself did finish', async () => {
    await server.register()
    await server.register()
    server.push.answer = () => 500
    expect(await server.cron()).toMatchObject({ status: 502, body: { ok: false, sent: 0, failed: 2 } })
    expect(await lastRun()).toBe(Date.now())
  })

  // cron-job.org switches a job off after more than 25 failures in a row, and then nobody gets a reminder any more.
  it('is not an error for longer than 3 hours in a row, so that one phone can’t get the scheduler switched off', async () => {
    await at('2026-09-29T17:00:00Z') // midnight in Jakarta
    const refused = await server.register({ time: '00:00' })
    const fine = await server.register({ time: '21:00' })
    server.push.answer = (push) => (push.endpoint === refused.endpoint ? 403 : 201)
    const statuses: number[] = []
    for (let run = 0; run < 3 * 96; run++) {
      statuses.push((await server.cron()).status)
      await server.passTime(15 * MINUTE)
    }
    expect(server.push.received(fine.endpoint)).toHaveLength(3)
    expect(statuses.slice(0, 13)).toEqual([...Array(12).fill(502), 200])
    const inARow = statuses.join('').split('200').map((errors) => errors.length / 3)
    expect(Math.max(...inARow)).toBe(12)
    // A push that does arrive ends it, so the warning comes back on every day on which that phone is refused.
    expect(inARow.filter((errors) => errors === 12).length).toBeGreaterThanOrEqual(3)
  })

  it('is an error again when pushes fail anew', async () => {
    await at('2026-09-29T17:05:00Z') // 00:05 in Jakarta
    await server.register({ time: '00:00' })
    await server.register({ time: '05:00' })
    const run = async (answer: number, wait: number) => {
      server.push.answer = () => answer
      const { status } = await server.cron()
      await server.passTime(wait)
      return status
    }
    expect([await run(500, 15 * MINUTE), await run(201, 5 * HOUR), await run(500, 0)]).toEqual([502, 200, 502])
  })

  it('is fine when some arrived', async () => {
    const phone = await server.register()
    await server.register()
    server.push.answer = (push) => (push.endpoint === phone.endpoint ? 500 : 201)
    expect(await server.cron()).toMatchObject({ status: 200, body: { ok: true, sent: 1, failed: 1 } })
  })

  it('a registration that is gone is no error, but one that fails next to it is', async () => {
    const gone = await server.register()
    server.push.answer = () => 410
    expect(await server.cron()).toMatchObject({ status: 200, body: { ok: true, sent: 0, failed: 0, removed: 1 } })
    const again = await server.register({ replaceClientId: gone.id })
    await server.register()
    server.push.answer = (push) => (push.endpoint === again.endpoint ? 410 : 500)
    await server.passTime(15 * MINUTE)
    expect(await server.cron()).toMatchObject({ status: 502, body: { ok: false, sent: 0, failed: 1, removed: 1 } })
  })

  it('is an error when the run could not finish, and “last ran” stays what it was', async () => {
    await server.register()
    await server.setTime('2026-09-30T14:10:00Z')
    await server.cron()
    const finished = Date.now()
    await server.passTime(DAY)
    server.upstash.before = (commands) => {
      if (commands.flat().some((word) => word.startsWith('mt:day:'))) throw new TypeError('fetch failed')
    }
    const { result } = await server.timed(server.cron(), 25 * SECOND)
    expect(result).toMatchObject({ status: 500, body: { ok: false } })
    server.upstash.before = () => undefined
    expect(await lastRun()).toBe(finished)
  })

  it('never says why in words of the system', async () => {
    await server.register()
    server.upstash.before = () => {
      throw new TypeError(`connect ECONNREFUSED ${REDIS_URL}`)
    }
    const { result } = await server.timed(server.cron(), 25 * SECOND)
    expect(result.status).toBe(500)
    for (const secret of ['ECONNREFUSED', REDIS_URL, REDIS_TOKEN, VAPID_PRIVATE_KEY, CRON_SECRET, 'mt:client']) expect(result.text).not.toContain(secret)
  })
})

describe('90 days without the app (FR-8.13)', () => {
  it('removes the registration, however often the scheduler ran', async () => {
    const phone = await server.register()
    for (let day = 0; day < 89; day++) {
      await server.cron()
      await server.passTime(DAY)
    }
    expect(server.push.received()).toHaveLength(89)
    await server.passTime(2 * DAY)
    await server.cron()
    expect(server.push.received()).toHaveLength(89)
    expect(await server.redis('SMEMBERS', 'mt:clients')).toEqual([])
    expect((await server.post('push/update', { pushClientId: phone.id })).status).toBe(404)
  })

  it.each([
    ['push/update', { time: '21:00' }],
    ['push/logged', { date: '2026-12-09' }],
    ['push/logged', { date: '2020-01-01' }],
    ['push/test', {}],
  ] as const)('starts them again with %s %o', async (endpoint, body) => {
    const phone = await server.register()
    await server.passTime(70 * DAY)
    expect((await server.post(endpoint, { pushClientId: phone.id, ...body })).status).toBe(200)
    await server.passTime(70 * DAY)
    expect((await server.post('push/update', { pushClientId: phone.id })).status).toBe(200)
    await server.passTime(91 * DAY)
    expect((await server.post(endpoint, { pushClientId: phone.id, ...body })).status).toBe(404)
  })

  it('starts counting for a registration from before this existed with the first run, and only once', async () => {
    const phone = await server.registeredLongAgo()
    await server.cron()
    await server.passTime(60 * DAY)
    await server.cron()
    await server.passTime(31 * DAY)
    expect((await server.post('push/update', { pushClientId: phone.id })).status).toBe(404)
  })
})

describe('registrations from before this release', () => {
  it('go on working without registering again', async () => {
    const phone = await server.registeredLongAgo({ dues: [{ date: '2026-10-01', kind: 'bill' }] })
    await server.cron()
    expect(server.push.received(phone.endpoint).sort()).toEqual(['bill', 'daily'])
    await server.passTime(15 * MINUTE)
    await server.cron()
    expect(server.push.received()).toHaveLength(2)
    expect((await server.post('push/logged', { pushClientId: phone.id, date: '2026-10-01' })).status).toBe(200)
    await server.passTime(DAY)
    await server.cron()
    expect(server.push.received().sort()).toEqual(['bill', 'bill', 'daily'])
    expect((await server.post('push/update', { pushClientId: phone.id, time: '20:00', timezone: 'Asia/Jakarta', lang: 'en', dues: [] })).status).toBe(200)
    await server.passTime(DAY)
    await server.cron()
    expect(server.push.accepted.at(-1)).toMatchObject({ kind: 'daily', body: "Have you recorded today's expenses?" })
  })

  it('also work without a language or due dates', async () => {
    const phone = await server.registeredLongAgo({ lang: undefined, dues: undefined, sentDues: undefined })
    await server.cron()
    expect(server.push.accepted).toMatchObject([{ endpoint: phone.endpoint, body: 'Sudah catat pengeluaran hari ini?' }])
  })

  it('on the day of the release, get nothing a second time and nothing after “logged today”', async () => {
    const dues = [{ date: '2026-10-01', kind: 'bill' }, { date: '2026-10-03', kind: 'credit' }]
    await server.registeredLongAgo({ lastDailySent: '2026-09-30', dues, sentDues: ['2026-10-01:1:bill'] })
    await server.registeredLongAgo({ lastLogged: '2026-09-30' })
    await server.cron()
    expect(server.push.received()).toEqual(['credit'])
  })

  it('on the days after it, the newest date counts', async () => {
    const old = await server.registeredLongAgo({ lastDailySent: '2026-09-29', lastLogged: '2026-09-29' })
    await server.post('push/logged', { pushClientId: old.id, date: '2026-09-30' })
    await server.cron()
    expect(server.push.received()).toEqual([])
    await server.passTime(DAY)
    await server.cron()
    expect(server.push.received()).toEqual(['daily'])
  })

  it('on the day of the release, a new time still brings a reminder today', async () => {
    const phone = await server.registeredLongAgo({ lastDailySent: '2026-09-30' })
    await server.post('push/update', { pushClientId: phone.id, time: '21:30' })
    await server.passTime(30 * MINUTE)
    await server.cron()
    expect(server.push.received()).toEqual(['daily'])
  })
})

describe('what is kept, and for how long', () => {
  it('forgets the marks of a day after three days, when no time zone can be on that date any more', async () => {
    const phone = await server.register()
    await server.cron()
    const days = ((await server.redis('KEYS', '*')) as string[]).filter((key) => key.startsWith('mt:day:'))
    expect(days).toHaveLength(1)
    expect(await server.redis('TTL', days[0])).toBe((3 * DAY) / SECOND)
    await server.passTime(50 * HOUR)
    expect(await server.redis('SMEMBERS', days[0])).toEqual(['daily:21:00'])
    await server.passTime(23 * HOUR)
    const left = (await server.redis('KEYS', '*')) as string[]
    expect(left.sort()).toEqual([`mt:client:${phone.id}`, 'mt:clients', 'mt:cron:lastRun'].sort())
  })

  it('sends nothing twice when the phone travels to a time zone where it is still that day', async () => {
    await at('2026-09-30T10:05:00Z') // 1 Oct 00:05 on Kiritimati (UTC+14)
    const phone = await server.register({ timezone: 'Pacific/Kiritimati', time: '00:00' })
    await server.cron()
    expect(server.push.received()).toEqual(['daily'])
    await server.passTime(49 * HOUR) // 2 Oct 11:05 UTC
    await server.post('push/update', { pushClientId: phone.id, timezone: 'Etc/GMT+12' }) // 1 Oct 23:05
    await server.cron()
    expect(server.push.received()).toEqual(['daily'])
  })

  it('keeps nothing of a run but the moment it finished and what was sent', async () => {
    await server.register()
    const before = ((await server.redis('KEYS', '*')) as string[]).sort()
    await server.passTime(2 * MINUTE)
    await server.cron()
    await server.passTime(2 * MINUTE)
    const after = ((await server.redis('KEYS', '*')) as string[]).filter((key) => !before.includes(key) && !key.startsWith('mt:day:'))
    expect(after).toEqual(['mt:cron:lastRun'])
  })
})
