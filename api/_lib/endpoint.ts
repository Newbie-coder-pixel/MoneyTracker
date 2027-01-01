import { missingPushConfig } from './config.js'
import { error, json, logError, readJson } from './http.js'
import { secondsToWait, type Limit } from './limit.js'
import { langOf, PUSH_TEXTS } from './messages.js'

type Errors = (typeof PUSH_TEXTS)['id']['errors']
type Body = Record<string, unknown> | null

/**
 * What every request of the app goes through (PRD §7.1): what the server is missing (names only), the limit per
 * address, and one answer for everything unexpected. The reason of that stays in the log of the server.
 */
export async function answer(request: Request, work: (body: Body, errors: Errors) => Response | Promise<Response>, limit: Limit = 'app'): Promise<Response> {
  // First of all, because it has the language of the phone.
  const body = request.method === 'POST' ? await readJson(request).catch(() => null) : null
  const errors = PUSH_TEXTS[langOf(body?.lang)].errors
  const missing = missingPushConfig()
  if (missing.length) return json({ error: errors.notConfigured, missing }, 503)
  try {
    const wait = await secondsToWait(request, limit)
    if (wait) return json({ error: errors.tooManyRequests }, 429, { 'retry-after': String(wait) })
    return await work(body, errors)
  } catch (e) {
    logError('request failed', e)
    return error(errors.serverProblem, 500)
  }
}
