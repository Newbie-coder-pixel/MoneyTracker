import { createHmac } from 'node:crypto'
import { logError } from './http.js'
import { countUp } from './store.js'

const WINDOW_SECONDS = 10 * 60
/** Requests in one window. Registering is rare and the only way to fill the list, so it has a counter of its own. */
const LIMITS = { app: 60, register: 10 }
export type Limit = keyof typeof LIMITS

/**
 * The address of the caller, as Vercel sets it: "we currently overwrite the X-Forwarded-For header and do not
 * forward external IPs. This restriction is in place to prevent IP spoofing."
 * (https://vercel.com/docs/headers/request-headers). No other header is looked at, because Vercel doesn't say
 * that of any other. If it ever adds to a list instead, the last one is its own.
 */
const addressOf = (request: Request) => request.headers.get('x-forwarded-for')?.split(',').pop()?.trim() ?? ''

/** Who is over a limit in this window. Kept here, so that whoever goes on asking costs the database nothing. */
let over = { window: 0, names: new Set<string>() }

/**
 * Seconds until this address may ask again, or 0 when it may now (PRD §7.1). What is stored is a keyed hash:
 * without the key nobody can find the address by trying all of them, and it is another one in every window.
 * When the counter can't be stored, everyone may ask.
 */
export async function secondsToWait(request: Request, limit: Limit): Promise<number> {
  const now = Math.floor(Date.now() / 1000)
  const window = Math.floor(now / WINDOW_SECONDS)
  if (over.window !== window) over = { window, names: new Set() }

  const name = createHmac('sha256', process.env.VAPID_PRIVATE_KEY ?? '').update(`rate:${limit}:${window}:${addressOf(request)}`).digest('hex').slice(0, 32)
  if (!over.names.has(name)) {
    const count = await countUp(name, WINDOW_SECONDS).catch((e: unknown) => {
      logError('limit not counted', e)
      return 0
    })
    if (count <= LIMITS[limit]) return 0
    over.names.add(name)
  }
  return (window + 1) * WINDOW_SECONDS - now
}
