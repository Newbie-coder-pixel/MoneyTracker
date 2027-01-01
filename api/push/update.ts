import { answer } from '../_lib/endpoint.js'
import { error, isClientId, json } from '../_lib/http.js'
import { isLang } from '../_lib/messages.js'
import { isValidTime, isValidTimezone, parseDues } from '../_lib/schedule.js'
import { getClient, updateClient } from '../_lib/store.js'

/** POST { pushClientId, time?, timezone?, lang?, dues? } — 404 tells the app to re-register (FR-8.11). */
export function POST(request: Request): Promise<Response> {
  return answer(request, async (body, errors) => {
    if (!body || !isClientId(body.pushClientId)) return error(errors.badBody, 400)
    const record = await getClient(body.pushClientId)
    if (!record) return error(errors.notRegistered, 404)

    const before = record.time
    if (body.time !== undefined) {
      if (!isValidTime(body.time)) return error(errors.badTime, 400)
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

    // A new time today should still be able to fire today.
    const timeChanged = record.time !== before
    if (timeChanged) record.lastDailySent = undefined
    return (await updateClient(body.pushClientId, record, timeChanged)) ? json({ ok: true }) : error(errors.notRegistered, 404)
  })
}
