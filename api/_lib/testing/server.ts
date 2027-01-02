import { vi } from 'vitest'
import type { PushSubscriptionData } from '../store.js'
import { FakeRedis, type Backend, type Reply } from './fakeRedis.js'
import { FakePushService, newSubscription } from './pushService.js'
import { startRealRedis } from './realRedis.js'
import { FakeUpstash, REDIS_TOKEN, REDIS_URL } from './upstash.js'

export const SECOND = 1000
export const MINUTE = 60 * SECOND
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

/** Made up; nothing here is or was ever used anywhere. */
export const CRON_SECRET = 'made-up-cron-secret'
export const VAPID_PRIVATE_KEY = 'made-up-private-key'
export const PHONE_IP = '203.0.113.7'

const ENDPOINTS = {
  'cron/reminders': () => import('../../cron/reminders.js'),
  'push/key': () => import('../../push/key.js'),
  'push/logged': () => import('../../push/logged.js'),
  'push/status': () => import('../../push/status.js'),
  'push/subscribe': () => import('../../push/subscribe.js'),
  'push/test': () => import('../../push/test.js'),
  'push/unsubscribe': () => import('../../push/unsubscribe.js'),
  'push/update': () => import('../../push/update.js'),
}
export type Endpoint = keyof typeof ENDPOINTS
type Handler = (request: Request) => Response | Promise<Response>

export interface Result {
  status: number
  body: Record<string, unknown>
  /** The answer as the phone gets it. */
  text: string
  headers: Headers
}

export interface Phone {
  id: string
  endpoint: string
  subscription: PushSubscriptionData
}

const realTimeout = setTimeout
/** Gives requests that are on their way the time to arrive; the clock of the test stands still. */
const breathe = () => new Promise<void>((resolve) => void realTimeout(resolve, 1))

/**
 * The functions of `api/` as they run on Vercel after a cold start, with a made-up database, push
 * service, clock and environment.
 */
export class TestServer {
  readonly push = new FakePushService()
  readonly upstash: FakeUpstash
  /** What the server wrote to its log. */
  readonly log: string[] = []
  /** Functions of `api/` that are being loaded. That takes real time, as a real database does. */
  private loading = 0
  private stopped = false
  private readonly backend: Backend

  constructor(backend: Backend) {
    this.backend = backend
    this.upstash = new FakeUpstash(backend)
  }

  /** A test that ran out of time still goes on. It ends here, before it changes anything for the next one. */
  private checkRunning(): void {
    if (this.stopped) throw new Error('The test of this server is over')
  }

  async call(endpoint: Endpoint, options: { body?: unknown; headers?: Record<string, string> } = {}): Promise<Result> {
    this.checkRunning()
    const method = options.body === undefined ? 'GET' : 'POST'
    this.loading++
    const functions = await ENDPOINTS[endpoint]().finally(() => void this.loading--)
    const handler = (functions as unknown as Partial<Record<string, Handler>>)[method]
    if (!handler) throw new Error(`${endpoint} has no ${method}`)
    const response = await handler(
      new Request(`https://app.test/api/${endpoint}`, {
        method,
        headers: { 'x-forwarded-for': PHONE_IP, 'x-real-ip': PHONE_IP, ...options.headers },
        body: typeof options.body === 'string' ? options.body : options.body === undefined ? undefined : JSON.stringify(options.body),
      }),
    )
    const text = await response.text()
    return { status: response.status, body: JSON.parse(text) as Record<string, unknown>, text, headers: response.headers }
  }

  post(endpoint: Endpoint, body: unknown, headers?: Record<string, string>): Promise<Result> {
    return this.call(endpoint, { body, headers })
  }

  cron(secret: string = CRON_SECRET): Promise<Result> {
    return this.call('cron/reminders', { headers: { authorization: `Bearer ${secret}` } })
  }

  /** The scheduler calls this many times, this far apart. Gives the status of every answer. */
  async cronEvery(apart: number, times: number): Promise<number[]> {
    const statuses: number[] = []
    for (let run = 0; run < times; run++) {
      statuses.push((await this.cron()).status)
      await this.passTime(apart)
    }
    return statuses
  }

  /** Registers a phone the way the app does: 21:00 in Jakarta, unless told otherwise. */
  async register(details: Record<string, unknown> = {}): Promise<Phone> {
    const subscription = (details.subscription as PushSubscriptionData | undefined) ?? newSubscription()
    const { status, body, text } = await this.post('push/subscribe', { time: '21:00', timezone: 'Asia/Jakarta', lang: 'id', dues: [], ...details, subscription })
    if (status !== 201) throw new Error(`Not registered: ${status} ${text}`)
    return { id: body.pushClientId as string, endpoint: subscription.endpoint, subscription }
  }

  /** A registration as releases before the day marks stored it: one record, without an expiry. */
  async registeredLongAgo(details: Record<string, unknown> = {}, id: string = crypto.randomUUID()): Promise<Phone> {
    const subscription = (details.subscription as PushSubscriptionData | undefined) ?? newSubscription()
    const record = { subscription, time: '21:00', timezone: 'Asia/Jakarta', lang: 'id', dues: [], sentDues: [], createdAt: Date.now(), updatedAt: Date.now(), ...details }
    await this.redis('SET', `mt:client:${id}`, JSON.stringify(record))
    await this.redis('SADD', 'mt:clients', id)
    return { id, endpoint: subscription.endpoint, subscription }
  }

  /** A command straight to the database, past the server. */
  async redis(...command: string[]): Promise<Reply> {
    const [answer] = await this.backend.run([command], false)
    if ('error' in answer) throw new Error(answer.error)
    return answer.result
  }

  async setTime(iso: string): Promise<void> {
    await this.passTime(new Date(iso).getTime() - Date.now())
  }

  async passTime(ms: number): Promise<void> {
    this.checkRunning()
    if (ms < 0) throw new Error('Time only goes forward')
    await vi.advanceTimersByTimeAsync(ms)
    await this.backend.age?.(ms)
  }

  /** Waits for something the server does, without any time going by. */
  async until(happened: () => boolean): Promise<void> {
    for (let i = 0; i < 5_000; i++) {
      if (happened()) return
      await breathe()
    }
    throw new Error('That never happened')
  }

  /**
   * Lets time go by until the work is done, and says how long that took. The clock goes from one timer to the
   * next, and stands still while the database is working or a function is loaded: what that really takes must not count.
   */
  async timed<T>(work: Promise<T>, atMost: number): Promise<{ result: T; took: number }> {
    const start = Date.now()
    let busy = true
    const done = () => void (busy = false)
    work.then(done, done)
    for (;;) {
      for (let i = 0; (i < 5 && busy) || this.upstash.working || this.loading; i++) await breathe()
      this.checkRunning()
      const took = Date.now() - start
      if (took > atMost) throw new Error(`Took ${took} ms, and may take ${atMost}`)
      if (!busy) return { result: await work, took }
      if (!vi.getTimerCount()) throw new Error('Still busy, and nothing will ever end that')
      await vi.advanceTimersToNextTimerAsync()
    }
  }

  async stop(): Promise<void> {
    this.stopped = true
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.doUnmock('web-push')
    await this.backend.stop?.()
  }
}

/** `env` takes names away (undefined) or changes them. */
export async function startServer(now: string, env: Record<string, string | undefined> = {}): Promise<TestServer> {
  const server = new TestServer(process.env.REAL_REDIS ? await startRealRedis() : new FakeRedis())
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'performance'], now: new Date(now) })
  // The real one has a clock of its own, which a test can't move.
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    const controller = new AbortController()
    setTimeout(() => controller.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError')), ms)
    return controller.signal
  })
  vi.spyOn(console, 'error').mockImplementation((...parts: unknown[]) => void server.log.push(parts.map((p) => (p instanceof Error ? `${p.name}: ${p.message}` : String(p))).join(' ')))
  const made = {
    CRON_SECRET,
    VAPID_PUBLIC_KEY: 'made-up-public-key',
    VAPID_PRIVATE_KEY,
    VAPID_SUBJECT: 'mailto:someone@example.com',
    UPSTASH_REDIS_REST_URL: REDIS_URL,
    UPSTASH_REDIS_REST_TOKEN: REDIS_TOKEN,
    KV_REST_API_URL: undefined,
    KV_REST_API_TOKEN: undefined,
    ...env,
  }
  for (const [name, value] of Object.entries(made)) vi.stubEnv(name, value)
  vi.stubGlobal('fetch', server.upstash.fetch)
  vi.resetModules()
  vi.doMock('web-push', () => ({ default: server.push.module }))
  return server
}
