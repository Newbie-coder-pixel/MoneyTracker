import { error, isClientId, json, readJson } from '../_lib/http.js'
import { langOf, PUSH_TEXTS } from '../_lib/messages.js'
import { sendPush } from '../_lib/push.js'
import { deleteClient, getClient } from '../_lib/store.js'

/** POST { pushClientId } — "Kirim notifikasi uji" (FR-8.9), in the registration's language. */
export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request)
  const fallback = PUSH_TEXTS[langOf(body?.lang)].errors
  if (!body || !isClientId(body.pushClientId)) return error(fallback.badBody, 400)
  const record = await getClient(body.pushClientId)
  if (!record) return error(fallback.notRegistered, 404)
  const text = PUSH_TEXTS[langOf(record.lang)]
  const result = await sendPush(record.subscription, {
    kind: 'test',
    title: 'Money Tracker',
    body: text.testBody,
    url: '/pengingat',
    tag: 'test',
  })
  if (result === 'gone') {
    await deleteClient(body.pushClientId)
    return error(text.errors.expired, 410)
  }
  return result === 'sent' ? json({ ok: true }) : error(text.errors.sendFailed, 502)
}
