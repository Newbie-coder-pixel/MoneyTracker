import { createECDH, randomBytes } from 'node:crypto'
import type { PushSubscriptionData } from '../store.js'

export interface Push {
  endpoint: string
  kind: string
  title: string
  body: string
  tag: string
}

/** Takes the place of `web-push`, so that no test ever sends anything. */
export class FakePushService {
  /** Every push that was tried, and those that were taken. */
  readonly tried: Push[] = []
  readonly accepted: Push[] = []
  /** HTTP status the push service answers with; never answering is a service that hangs. */
  answer: (push: Push) => number | Promise<number> = () => 201

  readonly module = {
    setVapidDetails: () => undefined,
    sendNotification: async (subscription: PushSubscriptionData, payload: string) => {
      const push = { endpoint: subscription.endpoint, ...(JSON.parse(payload) as Omit<Push, 'endpoint'>) }
      this.tried.push(push)
      const statusCode = await this.answer(push)
      if (statusCode < 200 || statusCode > 299) throw Object.assign(new Error('Received unexpected response code'), { statusCode })
      this.accepted.push(push)
      return { statusCode, body: '', headers: {} }
    },
  }

  /** What arrived on one phone, or on all of them. */
  received(endpoint?: string): string[] {
    return this.accepted.filter((p) => !endpoint || p.endpoint === endpoint).map((p) => p.kind)
  }
}

/** A subscription as a browser makes it, with keys of its own. */
export function newSubscription(name: string = randomBytes(8).toString('hex')): PushSubscriptionData {
  return {
    endpoint: `https://web.push.apple.com/${name}`,
    keys: { p256dh: createECDH('prime256v1').generateKeys('base64url'), auth: randomBytes(16).toString('base64url') },
  }
}
