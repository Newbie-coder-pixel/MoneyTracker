import { ECDH } from 'node:crypto'
import type { PushSubscriptionData } from './store.js'

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } })

export const error = (message: string, status: number) => json({ error: message }, status)

/**
 * Why something failed, for the log of the server only. What a library says may hold the data it was working
 * with: the one for Redis ends with the whole command, so that part is cut off.
 */
export function logError(what: string, e: unknown): void {
  const reason = e instanceof Error ? `${e.name}: ${e.message.split(', command was:')[0]}` : String(e)
  console.error(what, reason.slice(0, 300))
}

const MAX_BODY = 16 * 1024

/** Parses a small JSON body; null when missing, too big or malformed. */
export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  const text = await request.text()
  if (!text || text.length > MAX_BODY) return null
  try {
    const value: unknown = JSON.parse(text)
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isClientId = (id: unknown): id is string => typeof id === 'string' && UUID.test(id)

/**
 * Only real push services, so that the server can't be used to call others. Before their names come letters,
 * digits and hyphens only: `web-push` reads an address with an older parser than `URL`, and for that one
 * "https://evil.example;.push.apple.com" is evil.example.
 */
const PUSH_HOST = /^(?:[a-z0-9-]+\.)*(?:fcm\.googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/

const MAX_KEY = 200

/** Whether a push can be encrypted with these keys at all: a point on the P-256 curve and at least 16 bytes. */
function areKeys(p256dh: unknown, auth: unknown): boolean {
  if (typeof p256dh !== 'string' || typeof auth !== 'string' || p256dh.length > MAX_KEY || auth.length > MAX_KEY) return false
  const point = Buffer.from(p256dh, 'base64url')
  if (point.length !== 65 || Buffer.from(auth, 'base64url').length < 16) return false
  try {
    ECDH.convertKey(point, 'prime256v1')
    return true
  } catch {
    return false
  }
}

export function parseSubscription(value: unknown): PushSubscriptionData | null {
  const sub = value as Partial<PushSubscriptionData> | null
  if (!sub || typeof sub.endpoint !== 'string' || sub.endpoint.length > 1024) return null
  if (!sub.keys || !areKeys(sub.keys.p256dh, sub.keys.auth)) return null
  let url: URL
  try {
    url = new URL(sub.endpoint)
  } catch {
    return null
  }
  // No name or port next to the host either, which no push service has.
  if (!PUSH_HOST.test(url.hostname) || !url.href.startsWith(`https://${url.hostname}/`)) return null
  // The address as it was checked, not as it came in: "%2E" is a dot for the one parser and the end of the host for the other.
  return { endpoint: url.href, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }
}
