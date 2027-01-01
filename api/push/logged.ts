import { answer } from '../_lib/endpoint.js'
import { error, isClientId, json } from '../_lib/http.js'
import { datesAround, isValidDate, LOGGED } from '../_lib/schedule.js'
import { addMark, keepClient } from '../_lib/store.js'

/** POST { pushClientId, date } — "already logged today", with no amount or category (FR-8.3). */
export function POST(request: Request): Promise<Response> {
  return answer(request, async (body, errors) => {
    if (!body || !isClientId(body.pushClientId) || !isValidDate(body.date)) return error(errors.badBody, 400)
    if (!(await keepClient(body.pushClientId))) return error(errors.notRegistered, 404)
    // Any other date is nobody's today, so no reminder will ever ask for it.
    if (datesAround(new Date()).includes(body.date)) await addMark(body.pushClientId, body.date, LOGGED)
    return json({ ok: true })
  })
}
