import { answer } from '../_lib/endpoint.js'
import { error, isClientId, json } from '../_lib/http.js'
import { deleteClient } from '../_lib/store.js'

/** POST { pushClientId } */
export function POST(request: Request): Promise<Response> {
  return answer(request, async (body, errors) => {
    if (!body || !isClientId(body.pushClientId)) return error(errors.badBody, 400)
    await deleteClient(body.pushClientId)
    return json({ ok: true })
  })
}
