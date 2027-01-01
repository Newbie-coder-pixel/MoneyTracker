import { answer } from '../_lib/endpoint.js'
import { json } from '../_lib/http.js'
import { readLastRun } from '../_lib/store.js'

/** When the scheduler last finished (FR-8.12), with the clock of the server next to it: the one of a phone may be wrong. */
export function GET(request: Request): Promise<Response> {
  return answer(request, async () => json({ lastRun: await readLastRun(), now: Date.now() }))
}
