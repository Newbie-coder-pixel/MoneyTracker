import { answer } from '../_lib/endpoint.js'
import { json } from '../_lib/http.js'

/**
 * The VAPID public key, so it lives only in Vercel env vars (not in the client
 * build). Also the setup check: 503 lists missing env var names.
 */
export function GET(request: Request): Promise<Response> {
  return answer(request, () => json({ publicKey: process.env.VAPID_PUBLIC_KEY }))
}
