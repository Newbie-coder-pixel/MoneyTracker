import type { Answer, Backend, Reply } from './fakeRedis.js'

export const REDIS_URL = 'https://redis.test'
export const REDIS_TOKEN = 'made-up-redis-token'

const encode = (reply: Reply): Reply => {
  if (Array.isArray(reply)) return reply.map(encode)
  return typeof reply === 'string' && reply !== 'OK' ? Buffer.from(reply).toString('base64') : reply
}

/**
 * The HTTP side of Upstash in front of a backend, as a `fetch`. Any other address is an error,
 * so a test can't reach anything outside this computer.
 */
export class FakeUpstash {
  /** Commands of every request, in order. */
  readonly requests: string[][][] = []
  /**
   * Runs before a request reaches the database. Throwing is a network that fails, never answering one that hangs,
   * and throwing a `Response` is Upstash itself refusing it.
   */
  before: (commands: string[][]) => unknown = () => undefined
  /** Runs after the commands were carried out and before the answer goes back. */
  after: (commands: string[][]) => unknown = () => undefined
  /** Requests that the database is working on. A real one needs real time for that. */
  working = 0
  private readonly backend: Backend

  constructor(backend: Backend) {
    this.backend = backend
  }

  readonly fetch = async (input: unknown, init: RequestInit = {}): Promise<Response> => {
    const path = String(input).slice(REDIS_URL.length)
    if (!String(input).startsWith(REDIS_URL) || !['', '/', '/pipeline', '/multi-exec'].includes(path)) {
      throw new Error(`A test may not call ${String(input)}`)
    }
    const headers = new Headers(init.headers as Record<string, string>)
    if (headers.get('authorization') !== `Bearer ${REDIS_TOKEN}`) return Response.json({ error: 'WRONGPASS invalid or missing auth token' }, { status: 401 })
    const body = JSON.parse(String(init.body)) as unknown[]
    const single = path === '' || path === '/'
    const commands = (single ? [body] : (body as unknown[][])).map((command) => command.map(String))
    this.requests.push(commands)

    const answers = await this.orAborted(init.signal, async () => {
      await this.before(commands)
      this.working++
      const result = await this.backend.run(commands, path === '/multi-exec').finally(() => void this.working--)
      await this.after(commands)
      return result
    }).catch((e: unknown) => {
      if (e instanceof Response) return e
      throw e
    })
    if (answers instanceof Response) return answers
    const shown = answers.map((a: Answer) => ('error' in a ? a : { result: headers.get('upstash-encoding') === 'base64' ? encode(a.result) : a.result }))
    if (!single) return Response.json(shown)
    return Response.json(shown[0], { status: 'error' in shown[0] ? 400 : 200 })
  }

  private orAborted<T>(signal: AbortSignal | null | undefined, work: () => Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      const stop = () => reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'))
      if (signal?.aborted) return stop()
      signal?.addEventListener('abort', stop, { once: true })
      work().then(resolve, reject)
    })
  }
}
