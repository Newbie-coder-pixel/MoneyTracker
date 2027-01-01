import { createHash, timingSafeEqual } from 'node:crypto'
import { missingCronConfig } from '../_lib/config.js'
import { error, json } from '../_lib/http.js'
import { sendReminders } from '../_lib/run.js'

/** In seconds. A run stops itself before that (`run.ts`). */
export const config = { maxDuration: 30 }

const hash = (text: string) => createHash('sha256').update(text).digest()
/** Takes the same time whatever is wrong with it, so that the secret can't be guessed letter by letter. */
const isSame = (given: string, expected: string) => timingSafeEqual(hash(given), hash(expected))

/**
 * GET, called every 15 minutes by a scheduler with `Authorization: Bearer <CRON_SECRET>` (FR-8.4).
 * An error status is for the scheduler, which can warn about it: 500 when the run could not finish, 502 when
 * pushes failed and not one was taken (for 3 hours in a row at most). A registration that is gone or can't be
 * used is none by itself. The answer has numbers only.
 */
export async function GET(request: Request): Promise<Response> {
  const missing = missingCronConfig()
  if (missing.length) return json({ error: 'Not configured', missing }, 503)
  if (!isSame(request.headers.get('authorization') ?? '', `Bearer ${process.env.CRON_SECRET}`)) return error('Unauthorized', 401)

  const { finished, warn, ...counts } = await sendReminders()
  if (!finished) return json({ ok: false, error: 'The run did not finish', ...counts }, 500)
  if (warn) return json({ ok: false, error: 'No push was taken', ...counts }, 502)
  return json({ ok: true, ...counts })
}
