import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { connect, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Answer, Backend, Reply } from './fakeRedis.js'

type Raw = string | number | null | Error | Raw[]

/** One reply of the Redis protocol, and where the next one starts; null while it isn't complete yet. */
function parse(data: Buffer, at: number): [Raw, number] | null {
  const end = data.indexOf('\r\n', at)
  if (end < 0) return null
  const line = data.toString('utf8', at + 1, end)
  const next = end + 2
  switch (String.fromCharCode(data[at])) {
    case '+':
      return [line, next]
    case '-':
      return [new Error(line), next]
    case ':':
      return [Number(line), next]
    case '$': {
      const length = Number(line)
      if (length < 0) return [null, next]
      return data.length < next + length + 2 ? null : [data.toString('utf8', next, next + length), next + length + 2]
    }
    case '*': {
      const items: Raw[] = []
      let position = next
      for (let i = 0; i < Number(line); i++) {
        const item = parse(data, position)
        if (!item) return null
        items.push(item[0])
        position = item[1]
      }
      return [items, position]
    }
    default:
      throw new Error('Unexpected reply from redis-server')
  }
}

const toAnswer = (raw: Raw): Answer => (raw instanceof Error ? { error: raw.message } : { result: raw as Reply })

class RealRedis implements Backend {
  private received = Buffer.alloc(0)
  private readonly waiting: ((raw: Raw) => void)[] = []
  private readonly socket: Socket
  private readonly onStop: () => Promise<void>

  constructor(socket: Socket, onStop: () => Promise<void>) {
    this.socket = socket
    this.onStop = onStop
    socket.on('data', (data) => {
      this.received = Buffer.concat([this.received, data as Buffer])
      for (let reply = parse(this.received, 0); reply; reply = this.received.length ? parse(this.received, 0) : null) {
        this.received = this.received.subarray(reply[1])
        this.waiting.shift()?.(reply[0])
      }
    })
  }

  private send(commands: string[][]): Promise<Raw[]> {
    const replies = commands.map(() => new Promise<Raw>((resolve) => this.waiting.push(resolve)))
    this.socket.write(commands.map((args) => `*${args.length}\r\n${args.map((a) => `$${Buffer.byteLength(a)}\r\n${a}\r\n`).join('')}`).join(''))
    return Promise.all(replies)
  }

  async run(commands: string[][], atomic: boolean): Promise<Answer[]> {
    if (!atomic) return (await this.send(commands)).map(toAnswer)
    const result = (await this.send([['MULTI'], ...commands, ['EXEC']])).at(-1)!
    return Array.isArray(result) ? result.map(toAnswer) : commands.map(() => toAnswer(result))
  }

  async age(ms: number): Promise<void> {
    const [keys] = await this.send([['KEYS', '*']])
    for (const key of keys as string[]) {
      const [left] = await this.send([['PTTL', key]])
      if (Number(left) < 0) continue
      await this.send([Number(left) > ms ? ['PEXPIRE', key, String(Number(left) - ms)] : ['DEL', key]])
    }
  }

  stop(): Promise<void> {
    this.socket.destroy()
    return this.onStop()
  }
}

/**
 * A `redis-server` of its own, to see that the one in memory behaves like the real thing
 * (`REAL_REDIS=1 npx vitest run api`). It is started here, listens on a socket in a temporary folder
 * and on no port, writes nothing to disk, and is stopped afterwards. It takes no address, so it
 * can't be pointed at any other database.
 */
export async function startRealRedis(): Promise<Backend> {
  const folder = mkdtempSync(join(tmpdir(), 'mt-redis-'))
  const path = join(folder, 'socket')
  const server = spawn('redis-server', ['--port', '0', '--unixsocket', path, '--save', '', '--appendonly', 'no', '--dir', folder], { stdio: ['ignore', 'pipe', 'inherit'] })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.once('exit', () => reject(new Error('redis-server stopped')))
    server.stdout.on('data', (data) => String(data).includes('Ready to accept connections') && resolve())
  })
  const socket = connect(path)
  await once(socket, 'connect')
  return new RealRedis(socket, async () => {
    const stopped = once(server, 'exit')
    server.kill()
    await stopped
    rmSync(folder, { recursive: true, force: true })
  })
}
