import { missingPushConfig } from '../_lib/config.js'
import { error, isClientId, json, parseSubscription, readJson } from '../_lib/http.js'
import { isLang, langOf, PUSH_TEXTS } from '../_lib/messages.js'
import { isValidTime, isValidTimezone, parseDues } from '../_lib/schedule.js'
import { clientCount, deleteClient, MAX_CLIENTS, putClient } from '../_lib/store.js'

/**
 * POST { subscription, time, timezone, lang?, dues?, replaceClientId? } → { pushClientId }
 * (FR-8.2). A re-registration (FR-8.11) passes the old id so it is removed.
 */
export async function POST(request: Request): Promise<Response> {
  // Read once here so even an unexpected failure is reported in the user's language.
  const body = await readJson(request).catch(() => null)
  try {
    return await subscribe(body)
  } catch (e) {
    // Surface the reason (e.g. Redis unreachable) instead of a bare 500.
    console.error('subscribe failed', e)
    return error(PUSH_TEXTS[langOf(body?.lang)].errors.saveFailed(e instanceof Error ? e.message : String(e)), 500)
  }
}

async function subscribe(body: Record<string, unknown> | null): Promise<Response> {
  const errors = PUSH_TEXTS[langOf(body?.lang)].errors
  const missing = missingPushConfig()
  if (missing.length) return json({ error: errors.notConfigured, missing }, 503)
  if (!body) return error(errors.badBody, 400)
  const subscription = parseSubscription(body.subscription)
  if (!subscription) return error(errors.badSubscription, 400)
  if (!isValidTime(body.time)) return error(errors.badTime, 400)
  if (!isValidTimezone(body.timezone)) return error(errors.badTimezone, 400)
  if (body.lang !== undefined && !isLang(body.lang)) return error(errors.badLang, 400)

  if (isClientId(body.replaceClientId)) await deleteClient(body.replaceClientId)
  if ((await clientCount()) >= MAX_CLIENTS) return error(errors.tooManyDevices, 429)

  const id = crypto.randomUUID()
  const now = Date.now()
  await putClient(id, {
    subscription,
    time: body.time,
    timezone: body.timezone,
    lang: langOf(body.lang),
    dues: parseDues(body.dues),
    sentDues: [],
    lastLogged: undefined,
    createdAt: now,
    updatedAt: now,
  })
  return json({ pushClientId: id }, 201)
}
