import { Agent } from 'node:https'
import webpush from 'web-push'
import { logError } from './http.js'
import type { PushMessage } from './schedule.js'
import type { PushSubscriptionData } from './store.js'

/** How long a push service may take to answer, so that a slow one holds up nobody else. */
export const PUSH_TIMEOUT_MS = 8_000

let configured = false

function configure() {
  if (configured) return
  const publicKey = process.env.VAPID_PUBLIC_KEY
  const privateKey = process.env.VAPID_PRIVATE_KEY
  if (!publicKey || !privateKey) throw new Error('VAPID keys are not configured')
  webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? 'mailto:admin@example.com', publicKey, privateKey)
  configured = true
}

export type SendResult = 'sent' | 'gone' | 'failed'

/** 404/410 from the push service means the subscription is dead and must be removed (FR-8.4). */
export async function sendPush(
  subscription: PushSubscriptionData,
  message: PushMessage | { kind: 'test'; title: string; body: string; url: string; tag: string },
  timeoutMs = PUSH_TIMEOUT_MS,
): Promise<SendResult> {
  // A connection of its own, which is closed when the time is up. The library's own timeout only
  // counts silence: a service that sends one byte now and then could take as long as it likes.
  const agent = new Agent()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeIsUp = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer within ${timeoutMs} ms`)), timeoutMs)
  })
  try {
    configure()
    await Promise.race([webpush.sendNotification(subscription, JSON.stringify(message), { TTL: 60 * 60 * 6, urgency: 'normal', agent }), timeIsUp])
    return 'sent'
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode
    if (status === 404 || status === 410) return 'gone'
    logError(`push failed${status ? ` (${status})` : ''}`, e)
    return 'failed'
  } finally {
    clearTimeout(timer)
    agent.destroy()
  }
}
