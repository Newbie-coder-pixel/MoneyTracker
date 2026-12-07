import { error, isClientId, json, readJson } from '../_lib/http.js'
import { isLang, langOf, PUSH_TEXTS } from '../_lib/messages.js'
import { isValidTime, isValidTimezone, parseDues } from '../_lib/schedule.js'
import { getClient, putClient } from '../_lib/store.js'

/** POST { pushClientId, time?, timezone?, lang?, dues? } — 404 tells the app to re-register (FR-8.11). */
export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request)
  const errors = PUSH_TEXTS[langOf(body?.lang)].errors
  if (!body || !isClientId(body.pushClientId)) return error(errors.badBody, 400)
  const record = await getClient(body.pushClientId)
  if (!record) return error(errors.notRegistered, 404)

  if (body.time !== undefined) {
    if (!isValidTime(body.time)) return error(errors.badTime, 400)
    // A new time today should still be able to fire today.
    if (body.time !== record.time) record.lastDailySent = undefined
    record.time = body.time
  }
  if (body.timezone !== undefined) {
    if (!isValidTimezone(body.timezone)) return error(errors.badTimezone, 400)
    record.timezone = body.timezone
  }
  if (body.lang !== undefined) {
    if (!isLang(body.lang)) return error(errors.badLang, 400)
    record.lang = body.lang
  }
  if (body.dues !== undefined) record.dues = parseDues(body.dues)
  record.updatedAt = Date.now()
  await putClient(body.pushClientId, record)
  return json({ ok: true })
}
