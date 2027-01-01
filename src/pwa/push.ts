import { onManualTransactionSaved, onTransactionsChanged } from '../db/events'
import { db } from '../db/schema'
import { getSettings, setSetting } from '../db/settings'
import { getLang, t } from '../i18n'
import { dueDatesForPush } from '../lib/bills'
import { todayKey } from '../lib/dates'
import { isLoggedToday } from '../lib/loggedToday'
import { readScheduler, type Scheduler } from '../lib/scheduler'
import { serial } from '../lib/serial'
import { isIOS, isStandalone } from './install-prompt'
import { notificationStatus } from './notifications'

/**
 * Web Push client (FR-8). The server only ever receives: the subscription, reminder
 * time, time zone, display language, generic due dates, and "logged on <date>" — never amounts.
 */

const PENDING_LOGGED_KEY = 'mt-pending-logged'
/** How far ahead due dates are sent, so H-1/H-3 reminders arrive even if the app isn't opened. */
const DUE_HORIZON_DAYS = 35

/** Longer than the server takes at its slowest. Without it, one request on a bad connection holds up all that come after it. */
const REQUEST_TIMEOUT_MS = 20_000
/** When the server can't answer now and doesn't say for how long. */
const ASK_AGAIN_SECONDS = 10 * 60

const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

const ask = (path: string, init?: RequestInit): Promise<Response> => fetch(`/api/push/${path}`, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })

async function post(path: string, body: unknown): Promise<Response> {
  const response = await ask(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  if (response.status === 429 || response.status >= 500) askAgainLater(response)
  return response
}

let againTimer: number | undefined
/**
 * The server is in trouble, or had too many requests from this address (PRD §7.1). That says nothing about the
 * registration, so the phone keeps everything as it is, what waits keeps waiting, and it all goes out again later.
 */
function askAgainLater(response: Response): void {
  window.clearTimeout(againTimer)
  againTimer = window.setTimeout(() => void syncPushOnOpen(), (Number(response.headers.get('retry-after')) || ASK_AGAIN_SECONDS) * 1000)
}

/** Everything that changes the registration waits for its turn, so that a slow network can't lead to two of them. */
const queue = serial((work: () => Promise<unknown>) => work())
const inTurn = <T>(work: () => Promise<T>) => queue(work) as Promise<T>

function base64UrlToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(padded)
  const bytes = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

/** Upcoming due dates with generic kinds only (FR-8.5). */
async function dueDates(): Promise<{ date: string; kind: 'bill' | 'credit' }[]> {
  const [recurring, occurrences, wallets, txs] = await Promise.all([
    db.recurring.toArray(),
    db.recurringOccurrences.toArray(),
    db.wallets.toArray(),
    db.transactions.toArray(),
  ])
  const handled = new Set(occurrences.filter((o) => o.status !== 'pending').map((o) => `${o.recurringId}:${o.date}`))
  return dueDatesForPush({ recurring, handled, cards: wallets, txs }, todayKey(), DUE_HORIZON_DAYS)
}

export type EnableResult =
  | { ok: true }
  | { ok: false; reason: 'unsupported' | 'ios-install' | 'denied' | 'no-sw' | 'server' | 'not-configured'; detail?: string }

/** A server-side setup/storage problem, carrying a human-readable reason for the owner. */
class PushServerError extends Error {
  readonly notConfigured: boolean
  constructor(message: string, notConfigured = false) {
    super(message)
    this.notConfigured = notConfigured
  }
}

async function serverError(response: Response, step: string): Promise<PushServerError> {
  let body: { error?: string; missing?: string[] } = {}
  try {
    body = await response.json()
  } catch {
    // Not JSON (e.g. a 404 page when api/ wasn't deployed).
  }
  if (body.missing?.length) return new PushServerError(t().push.notConfigured(body.missing.join(', ')), true)
  return new PushServerError(`${step}: ${body.error ?? 'HTTP ' + response.status}`)
}

async function register(subscription: PushSubscription, replaceClientId?: string): Promise<boolean> {
  const settings = await getSettings()
  const response = await post('subscribe', {
    subscription: subscription.toJSON(),
    time: settings.dailyReminderTime,
    timezone: timezone(),
    lang: getLang(),
    dues: await dueDates(),
    replaceClientId,
  })
  if (!response.ok) throw await serverError(response, t().push.registerFailed)
  const { pushClientId } = (await response.json()) as { pushClientId: string }
  await setSetting('pushClientId', pushClientId)
  await setSetting('pushEndpoint', subscription.endpoint)
  await setSetting('pushEnabled', true)
  // The server may know nothing of today yet: this is the first registration, or the old one was gone.
  if (isLoggedToday(await db.transactions.toArray(), new Date())) setWaitingLogged(todayKey())
  await sendLogged()
  return true
}

async function subscribe(registration: ServiceWorkerRegistration): Promise<PushSubscription | null> {
  const keyResponse = await ask('key')
  if (!keyResponse.ok) throw await serverError(keyResponse, t().push.keyFailed)
  const { publicKey } = (await keyResponse.json()) as { publicKey: string }
  return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(publicKey) })
}

/** Must be called from a tap: permission is only asked after the user presses the button (FR-8.2). */
export async function enablePush(): Promise<EnableResult> {
  // iPhone: push only works in the installed PWA on iOS 16.4+ (FR-8.8).
  if (isIOS() && !isStandalone()) return { ok: false, reason: 'ios-install' }
  if (notificationStatus() === 'unsupported' || !('PushManager' in window)) return { ok: false, reason: 'unsupported' }
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return { ok: false, reason: 'denied' }
  const registration = await navigator.serviceWorker.getRegistration()
  if (!registration) return { ok: false, reason: 'no-sw' }
  return inTurn(() => subscribeAndRegister(registration))
}

async function subscribeAndRegister(registration: ServiceWorkerRegistration): Promise<EnableResult> {
  try {
    const subscription = (await registration.pushManager.getSubscription()) ?? (await subscribe(registration))
    if (!subscription) return { ok: false, reason: 'server' }
    const settings = await getSettings()
    return (await register(subscription, settings.pushClientId)) ? { ok: true } : { ok: false, reason: 'server' }
  } catch (e) {
    console.error('Push subscribe failed', e)
    if (e instanceof PushServerError) return { ok: false, reason: e.notConfigured ? 'not-configured' : 'server', detail: e.message }
    // Browser-side failure, e.g. pushManager.subscribe rejected.
    return { ok: false, reason: 'server', detail: e instanceof Error ? e.message : String(e) }
  }
}

export const disablePush = (): Promise<void> => inTurn(unregister)

async function unregister(): Promise<void> {
  const settings = await getSettings()
  const registration = await navigator.serviceWorker?.getRegistration()
  await (await registration?.pushManager.getSubscription())?.unsubscribe()
  if (settings.pushClientId) await post('unsubscribe', { pushClientId: settings.pushClientId }).catch(() => undefined)
  await setSetting('pushEnabled', false)
  // The id stays: when push is turned on again today, the server knows by it what this phone already had.
  await setSetting('pushEndpoint', undefined)
}

/** Sends the current time, zone, language and due dates; re-registers if the server forgot us. */
export const pushUpdate = (): Promise<void> => inTurn(sendUpdate)

async function sendUpdate(): Promise<void> {
  const settings = await getSettings()
  if (!settings.pushEnabled || !settings.pushClientId || !navigator.onLine) return
  const response = await post('update', {
    pushClientId: settings.pushClientId,
    time: settings.dailyReminderTime,
    timezone: timezone(),
    lang: getLang(),
    dues: await dueDates(),
  })
  // After 90 days without the app (FR-8.13), or because the push service said this phone was gone.
  if (response.status === 404) {
    const subscription = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()
    if (subscription) await register(subscription, settings.pushClientId)
  }
}

/**
 * On every open, on a new day in an app left open, after restore / delete-all, and when the phone
 * is online again: make sure the browser's subscription matches the one the server knows,
 * re-registering if it changed or vanished (FR-8.11); then refresh due dates and send what waits.
 */
export const syncPushOnOpen = (): Promise<void> => inTurn(sync)

async function sync(): Promise<void> {
  try {
    const settings = await getSettings()
    if (!settings.pushEnabled || notificationStatus() !== 'granted' || !navigator.onLine) return
    const registration = await navigator.serviceWorker.getRegistration()
    if (!registration) return
    let subscription = await registration.pushManager.getSubscription()
    if (!subscription || subscription.endpoint !== settings.pushEndpoint || !settings.pushClientId) {
      subscription ??= await subscribe(registration)
      if (subscription) await register(subscription, settings.pushClientId)
      return
    }
    await sendUpdate()
    await sendLogged()
  } catch (e) {
    console.error('Push sync failed', e)
  }
}

export async function sendTestPush(): Promise<boolean> {
  const settings = await getSettings()
  if (!settings.pushClientId) return false
  const response = await post('test', { pushClientId: settings.pushClientId })
  return response.ok
}

/** When the scheduler last ran (FR-8.12). Without a connection or a proper answer that is simply not known. */
export async function askScheduler(): Promise<Scheduler> {
  if (!navigator.onLine) return { state: 'offline' }
  try {
    const response = await ask('status')
    return response.ok ? readScheduler(await response.json()) : { state: 'unknown' }
  } catch {
    return { state: navigator.onLine ? 'unknown' : 'offline' }
  }
}

// "Logged today" waits in localStorage until the server has it (FR-8.3), and here when that is blocked.
let waitingLogged: string | undefined
function getWaitingLogged(): string | undefined {
  try {
    return localStorage.getItem(PENDING_LOGGED_KEY) ?? waitingLogged
  } catch {
    return waitingLogged
  }
}
function setWaitingLogged(date: string | undefined): void {
  waitingLogged = date
  try {
    if (date) localStorage.setItem(PENDING_LOGGED_KEY, date)
    else localStorage.removeItem(PENDING_LOGGED_KEY)
  } catch {
    // Storage blocked: it waits until the app is closed.
  }
}

/** The registration and date the server heard last: once a day is enough, not with every transaction. */
let toldLogged = ''

async function sendLogged(): Promise<void> {
  const date = getWaitingLogged()
  if (!date || !navigator.onLine) return
  const { pushEnabled, pushClientId } = await getSettings()
  if (!pushEnabled || !pushClientId) return
  const news = `${pushClientId} ${date}`
  if (toldLogged !== news) {
    try {
      // Anything but "ok" leaves it waiting, also when the server doesn't know this phone: it goes out again after registering.
      if (!(await post('logged', { pushClientId, date })).ok) return
      toldLogged = news
    } catch {
      return // Offline or server down.
    }
  }
  if (getWaitingLogged() === date) setWaitingLogged(undefined)
}

// Card payments, edits, deletions and adjustments change due dates; send them, debounced.
let updateTimer: number | undefined
export function schedulePushUpdate(): void {
  window.clearTimeout(updateTimer)
  updateTimer = window.setTimeout(() => void pushUpdate().catch(() => undefined), 3000)
}

onManualTransactionSaved(() => {
  setWaitingLogged(todayKey())
  void inTurn(sendLogged)
})
onTransactionsChanged(schedulePushUpdate)
window.addEventListener('online', () => void syncPushOnOpen())
