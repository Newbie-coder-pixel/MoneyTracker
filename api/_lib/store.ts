import { Redis } from '@upstash/redis'
import { parseSubscription } from './http.js'
import { isLang } from './messages.js'
import { dailyMark, datesAround, isValidTime, isValidTimezone, localNow, marksFromBefore, parseDues, type ClientState } from './schedule.js'

/**
 * Everything the server keeps (PRD §7.1), and for how long:
 *
 * - `mt:clients`: the ids of all registrations. Stays; ids of registrations that are gone are taken off.
 * - `mt:client:<id>`: one registration. 90 days after the app was last in touch.
 * - `mt:day:<phone>:<date>`: the marks of one local date: what was sent, and "something was logged". 3 days.
 * - `mt:claim:<phone>:<date>:<mark>`: a reminder that a run is sending at this moment. 60 seconds.
 * - `mt:rate:<name>`: how often an address asked (`limit.ts`). 10 minutes.
 * - `mt:cron:lastRun`: when a run last finished. Stays.
 * - `mt:cron:failingSince`: since when no push is taken any more. 1 day, or until one is.
 *
 * The app writes the registrations, and a run writes marks, reservations and `lastRun`. Nothing is read,
 * changed and written back by both, so neither can undo what the other one just stored.
 */

export interface PushSubscriptionData {
  endpoint: string
  keys: { p256dh: string; auth: string }
}

export interface ClientRecord extends ClientState {
  subscription: PushSubscriptionData
  createdAt: number
  updatedAt: number
}

/** Personal-use app (PRD §1): a hard cap keeps a leaked URL from filling the free tier. */
export const MAX_CLIENTS = 50

const DAY_SECONDS = 24 * 60 * 60
const CLIENT_SECONDS = 90 * DAY_SECONDS
/**
 * A date is today somewhere on earth for 50 hours (from UTC+14 to UTC−12), and a reminder is only ever sent
 * on its own date. After three days nothing can ask for its mark any more, wherever the phone travels.
 */
const MARKS_SECONDS = 3 * DAY_SECONDS
/** Longer than a run can take, and far shorter than the time until the next one. */
const CLAIM_SECONDS = 60
/** How long the database may take for one call, with a second attempt when the connection fails. */
export const CALL_TIMEOUT_MS = 4_000

const CLIENTS = 'mt:clients'
const LAST_RUN = 'mt:cron:lastRun'
const FAILING_SINCE = 'mt:cron:failingSince'
const clientKey = (id: string) => `mt:client:${id}`
const dayKey = (id: string, date: string) => `mt:day:${phoneOf(id)}:${date}`
const claimKey = (id: string, date: string, mark: string) => `mt:claim:${phoneOf(id)}:${date}:${mark}`

/** The first three groups of the id. */
const PHONE_LENGTH = 18
/**
 * The part of an id that stays the same when a phone registers again. Marks and reservations go by it, so what
 * the phone already had goes on counting: also when the old registration is gone, and also for a run that is
 * sending to the old one at that moment.
 */
const phoneOf = (id: string) => id.slice(0, PHONE_LENGTH)
const newId = (before: string | undefined) => {
  const id = crypto.randomUUID()
  return before ? phoneOf(before) + id.slice(PHONE_LENGTH) : id
}

let redis: Redis | null = null

/** Works with Upstash env names and the Vercel Marketplace (KV_*) names. */
function db(): Redis {
  if (!redis) {
    const url = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL
    const token = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN
    if (!url || !token) throw new Error('Redis is not configured (UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN)')
    redis = new Redis({
      url,
      token,
      // A function, never the signal itself: with that, the library answers a call that was
      // broken off with the text "Aborted", as if it came from the database.
      signal: () => AbortSignal.timeout(CALL_TIMEOUT_MS),
      retry: { retries: 1, backoff: () => 200 },
    })
  }
  return redis
}

/** A stored registration that reminders can be sent with, or null. What isn't known is left out. */
function readRecord(stored: unknown): ClientRecord | null {
  if (!stored || typeof stored !== 'object') return null
  const r = stored as Record<string, unknown>
  const subscription = parseSubscription(r.subscription)
  if (!subscription || !isValidTime(r.time) || !isValidTimezone(r.timezone)) return null
  const text = (value: unknown) => (typeof value === 'string' ? value : undefined)
  return {
    subscription,
    time: r.time,
    timezone: r.timezone,
    lang: isLang(r.lang) ? r.lang : undefined,
    dues: parseDues(r.dues),
    sentDues: Array.isArray(r.sentDues) ? r.sentDues.filter((mark) => typeof mark === 'string') : [],
    lastDailySent: text(r.lastDailySent),
    lastLogged: text(r.lastLogged),
    createdAt: Number(r.createdAt) || 0,
    updatedAt: Number(r.updatedAt) || 0,
  }
}

export interface Clients {
  /** Every registration that is stored; `record` is null when it can't be read. */
  clients: { id: string; record: ClientRecord | null }[]
  /** Ids that are still on the list although their registration is gone. */
  expired: string[]
}

export async function readClients(): Promise<Clients> {
  const ids = (await db().smembers(CLIENTS)).map(String)
  if (!ids.length) return { clients: [], expired: [] }
  const stored = await db().mget<unknown[]>(ids.map(clientKey))
  return {
    clients: ids.map((id, i) => ({ id, record: readRecord(stored[i]) })).filter((_, i) => stored[i] !== null),
    expired: ids.filter((_, i) => stored[i] === null),
  }
}

/** One registration; null also when it can't be read, because registering again is what repairs it. */
export async function getClient(id: string): Promise<ClientRecord | null> {
  return readRecord(await db().get(clientKey(id)))
}

/**
 * Stores a new registration in the place of older ones of the same phone: the one it names (`replaces`) and any
 * with the same address. Everything is one transaction that saves first and deletes afterwards, so whatever
 * happens, the phone has the new one or still the old one. What was done today is taken over, so the phone
 * doesn't get a reminder again, or one for a day it already logged. Null when the list is full.
 */
export async function registerClient(record: ClientRecord, replaces?: string): Promise<string | null> {
  const { clients, expired } = await readClients()
  const older = clients.filter((c) => c.id === replaces || c.record?.subscription.endpoint === record.subscription.endpoint)
  if (clients.length - older.length >= MAX_CLIENTS) return null

  const id = newId(replaces ?? older[0]?.id)
  const now = new Date()
  const tx = db().multi()
  tx.set(clientKey(id), record, { ex: CLIENT_SECONDS })
  tx.sadd(CLIENTS, id)
  for (const date of datesAround(now)) {
    const key = dayKey(id, date)
    const others = [...new Set(older.map((c) => dayKey(c.id, date)))].filter((other) => other !== key)
    const [first, ...rest] = older.flatMap((c) => (c.record ? marksFromBefore(c.record, date) : []))
    if (others.length) tx.sunionstore(key, key, ...others)
    if (first) tx.sadd(key, first, ...rest)
    if (others.length || first) tx.expire(key, MARKS_SECONDS)
  }
  if (older.some((c) => c.record && c.record.time !== record.time)) allowDailyToday(tx, id, record)
  const gone = [...older.map((c) => c.id), ...expired]
  if (gone.length) {
    tx.del(...gone.map(clientKey))
    tx.srem(CLIENTS, ...gone)
  }
  await tx.exec()
  return id
}

/** After a change of the time: a reminder may come today, even if one was sent at that same time before. */
function allowDailyToday(tx: ReturnType<Redis['multi']>, id: string, record: ClientRecord): void {
  tx.srem(dayKey(id, localNow(new Date(), record.timezone).date), dailyMark(record.time))
}

/** Stores what the phone changed; false when its registration was removed meanwhile, which this never brings back. */
export async function updateClient(id: string, record: ClientRecord, timeChanged: boolean): Promise<boolean> {
  const tx = db().multi()
  tx.set(clientKey(id), { ...record, updatedAt: Date.now() }, { xx: true, ex: CLIENT_SECONDS })
  if (timeChanged) allowDailyToday(tx, id, record)
  const [stored] = await tx.exec<unknown[]>()
  return stored === 'OK'
}

/** The app was in touch, so its 90 days start again; false when there is no such registration. */
export async function keepClient(id: string): Promise<boolean> {
  return (await db().expire(clientKey(id), CLIENT_SECONDS)) === 1
}

export async function deleteClient(id: string): Promise<void> {
  await db().multi().del(clientKey(id)).srem(CLIENTS, id).exec()
}

/**
 * The housekeeping of a run: takes what is gone off the list, and starts the 90 days of registrations from
 * before they existed. Days that are running already go on, or a run would keep every phone forever.
 */
export async function tidyClients({ clients, expired }: Clients): Promise<void> {
  const pipeline = db().pipeline()
  for (const { id } of clients) pipeline.expire(clientKey(id), CLIENT_SECONDS, 'NX')
  if (expired.length) pipeline.srem(CLIENTS, ...expired)
  if (pipeline.length()) await pipeline.exec()
}

/** Stores that something is done on this date. */
export async function addMark(id: string, date: string, mark: string): Promise<void> {
  const key = dayKey(id, date)
  await db().multi().sadd(key, mark).expire(key, MARKS_SECONDS).exec()
}

/**
 * Takes reminders for this run, so that another one at the same moment leaves them alone, and reads the marks of
 * their day in the same step: a run that finished just before this has stored them by now. A reservation ends by
 * itself, also after a run that broke off or a push that failed.
 */
export async function reserve(id: string, date: string, marks: string[]): Promise<{ reserved: string[]; done: Set<string> }> {
  const keys = marks.map((mark) => claimKey(id, date, mark))
  // Says whose it is. When the answer got lost and the library asks again, these are the own ones, not those of another run.
  const own = crypto.randomUUID()
  const tx = db().multi()
  for (const key of keys) tx.set(key, own, { nx: true, ex: CLAIM_SECONDS })
  tx.mget(...keys)
  tx.smembers(dayKey(id, date))
  const [holders, done] = (await tx.exec<unknown[]>()).slice(-2) as [unknown[], unknown[]]
  return { reserved: marks.filter((_, i) => holders[i] === own), done: new Set(done.map(String)) }
}

/** One more in a counter that disappears after so many seconds. */
export async function countUp(name: string, seconds: number): Promise<number> {
  const key = `mt:rate:${name}`
  const [count] = await db().multi().incr(key).expire(key, seconds, 'NX').exec()
  return count
}

/** When a run last went through everything it had to do (FR-8.12), in ms. */
export const readLastRun = (): Promise<number | null> => db().get<number>(LAST_RUN)
/** Stores that, and since when no push is taken any more. Returns how long that has been so, in ms. */
export async function saveLastRun(at: number, noneTaken: boolean): Promise<number> {
  const tx = db().multi().set(LAST_RUN, at)
  if (!noneTaken) {
    await tx.del(FAILING_SINCE).exec()
    return 0
  }
  const answers = await tx.set(FAILING_SINCE, at, { nx: true, ex: DAY_SECONDS }).get(FAILING_SINCE).exec<unknown[]>()
  return at - Number(answers[2])
}
