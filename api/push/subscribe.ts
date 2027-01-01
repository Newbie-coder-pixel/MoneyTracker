import { answer } from '../_lib/endpoint.js'
import { error, isClientId, json, parseSubscription } from '../_lib/http.js'
import { isLang, langOf } from '../_lib/messages.js'
import { isValidTime, isValidTimezone, parseDues } from '../_lib/schedule.js'
import { registerClient } from '../_lib/store.js'

/**
 * POST { subscription, time, timezone, lang?, dues?, replaceClientId? } → { pushClientId }
 * (FR-8.2). A re-registration (FR-8.11) passes the old id, whose place it takes.
 */
export function POST(request: Request): Promise<Response> {
  return answer(
    request,
    async (body, errors) => {
      if (!body) return error(errors.badBody, 400)
      const subscription = parseSubscription(body.subscription)
      if (!subscription) return error(errors.badSubscription, 400)
      if (!isValidTime(body.time)) return error(errors.badTime, 400)
      if (!isValidTimezone(body.timezone)) return error(errors.badTimezone, 400)
      if (body.lang !== undefined && !isLang(body.lang)) return error(errors.badLang, 400)

      const now = Date.now()
      const pushClientId = await registerClient(
        { subscription, time: body.time, timezone: body.timezone, lang: langOf(body.lang), dues: parseDues(body.dues), sentDues: [], createdAt: now, updatedAt: now },
        isClientId(body.replaceClientId) ? body.replaceClientId : undefined,
      )
      return pushClientId ? json({ pushClientId }, 201) : error(errors.tooManyDevices, 409)
    },
    'register',
  )
}
