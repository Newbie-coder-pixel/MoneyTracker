import { once } from 'node:events'
import https from 'node:https'
import { createServer, type AddressInfo, type Socket } from 'node:net'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import webpush from 'web-push'
import { parseSubscription } from './http'
import { PUSH_TIMEOUT_MS, sendPush } from './push'
import { newSubscription } from './testing/pushService'

// The real library, so that its options really do what sendPush counts on. It only ever talks to a server of this file.
// The time that a push may take only goes by when a test says so: how fast this computer is must not count.
const message = { kind: 'test', title: 'x', body: 'x', url: '/', tag: 'x' } as const
const sockets: Socket[] = []
const server = createServer((socket) => void sockets.push(socket))
let port = 0

beforeEach(async () => {
  const keys = webpush.generateVAPIDKeys()
  vi.stubEnv('VAPID_PUBLIC_KEY', keys.publicKey)
  vi.stubEnv('VAPID_PRIVATE_KEY', keys.privateKey)
  vi.stubEnv('VAPID_SUBJECT', 'mailto:someone@example.com')
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  port = (server.address() as AddressInfo).port
})
afterEach(async () => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  server.close()
  await once(server, 'close')
})

it('gives up on a push service that says nothing when its time is up, and closes the connection', async () => {
  let result: string | undefined
  void sendPush({ ...newSubscription(), endpoint: `https://127.0.0.1:${port}/x` }, message).then((answer) => (result = answer))
  await once(server, 'connection')
  await vi.advanceTimersByTimeAsync(PUSH_TIMEOUT_MS - 1)
  expect(result).toBeUndefined()
  await vi.advanceTimersByTimeAsync(1)
  expect(result).toBe('failed')
  expect(sockets).toHaveLength(1)
  if (!sockets[0].destroyed) await once(sockets[0].resume(), 'close')
})

it('a push that can’t be made is one that failed, not a crash', async () => {
  expect(await sendPush({ endpoint: `https://127.0.0.1:${port}/x`, keys: { p256dh: 'AAAA', auth: 'AAAA' } }, message)).toBe('failed')
})

/** The servers that are really called for a push to this address, if it is accepted at all. */
async function calledFor(endpoint: string): Promise<(string | null | undefined)[]> {
  const called: (string | null | undefined)[] = []
  const request = vi.spyOn(https, 'request').mockImplementation(((options: https.RequestOptions) => {
    called.push(options.hostname)
    throw new Error('not in a test')
  }) as typeof https.request)
  const subscription = parseSubscription({ ...newSubscription(), endpoint })
  if (subscription) await sendPush(subscription, message)
  request.mockRestore()
  return called
}

// The library reads an address with an older parser than the one that checks it, and that one ends a host at
// other characters. So every one of them is tried, as it is and encoded.
it('calls nobody but a push service, however the address is written', async ({ signal }) => {
  const characters = Array.from({ length: 128 }, (_, code) => String.fromCharCode(code))
  for (const character of [...characters, ...characters.map((c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`), '。', '；', '％', '\u00ad', '%25%32%45', '%E3%80%82']) {
    signal.throwIfAborted()
    for (const host of [`evil.example${character}.fcm.googleapis.com`, `evil.example${character}fcm.googleapis.com`, `evil.example${character}@web.push.apple.com`, `fcm.googleapis.com${character}.evil.example`]) {
      for (const called of await calledFor(`https://${host}/x`)) expect(called, host).toMatch(/^([a-z0-9-]+\.)*(fcm\.googleapis|push\.apple)\.com$/)
    }
  }
})

it.each([
  'https://fcm.googleapis.com/fcm/send/dE3-abc_DEF:APA91bH-xyz_0123',
  'https://web.push.apple.com/QGuQyavXutnMHqF-abc_DEF',
  'https://updates.push.services.mozilla.com/wpush/v2/gAAAAABk-abc_DEF==',
  'https://wns2-by3p.notify.windows.com/w/?token=BQYAAAB%2fabc%2bdef%3d%3d',
])('accepts the address of a real push service as it is: %s', async (endpoint) => {
  expect(parseSubscription({ ...newSubscription(), endpoint })?.endpoint).toBe(endpoint)
  expect(await calledFor(endpoint)).toEqual([new URL(endpoint).hostname])
})
