import { answer } from '../_lib/endpoint.js'
import { error, isClientId, json } from '../_lib/http.js'
import { langOf, PUSH_TEXTS } from '../_lib/messages.js'
import { sendPush } from '../_lib/push.js'
import { deleteClient, getClient, keepClient } from '../_lib/store.js'

/** POST { pushClientId } — "Kirim notifikasi uji" (FR-8.9), in the registration's language. */
export function POST(request: Request): Promise<Response> {
  return answer(request, async (body, errors) => {
    if (!body || !isClientId(body.pushClientId)) return error(errors.badBody, 400)
    const record = await getClient(body.pushClientId)
    if (!record) return error(errors.notRegistered, 404)
    await keepClient(body.pushClientId)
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
  })
}
