export type Reply = string | number | null | Reply[]
export type Answer = { result: Reply } | { error: string }

/** What the commands of the server run on: a Redis in memory, or a real one of its own (`realRedis.ts`). */
export interface Backend {
  run(commands: string[][], atomic: boolean): Promise<Answer[]>
  /** Brings every expiry nearer; the one in memory follows the clock of the test by itself. */
  age?(ms: number): Promise<void>
  stop?(): Promise<void>
}

interface Entry {
  value: string | Set<string>
  /** Moment it is gone, in ms; missing = never. */
  until?: number
}

const WRONG_TYPE = 'WRONGTYPE Operation against a key holding the wrong kind of value'

/**
 * Redis in memory, with only the commands the server uses. Anything else is an error, also an
 * option it doesn't know, so that no test passes on something the real one would refuse.
 */
export class FakeRedis implements Backend {
  private entries = new Map<string, Entry>()

  async run(commands: string[][], atomic: boolean): Promise<Answer[]> {
    const answers: Answer[] = []
    for (const command of commands) {
      // Others may come in between the commands of a pipeline, but not of a transaction.
      if (!atomic) await Promise.resolve()
      try {
        answers.push({ result: this.execute(command) })
      } catch (e) {
        answers.push({ error: (e as Error).message })
      }
    }
    return answers
  }

  private entry(key: string): Entry | undefined {
    const entry = this.entries.get(key)
    if (entry?.until !== undefined && entry.until <= Date.now()) {
      this.entries.delete(key)
      return undefined
    }
    return entry
  }

  private text(key: string): string | null {
    const value = this.entry(key)?.value ?? null
    if (value instanceof Set) throw new Error(WRONG_TYPE)
    return value
  }

  private members(key: string): Set<string> {
    const value = this.entry(key)?.value ?? new Set<string>()
    if (typeof value === 'string') throw new Error(WRONG_TYPE)
    return value
  }

  private execute([name, ...args]: string[]): Reply {
    const key = args[0]
    switch (name.toUpperCase()) {
      case 'GET':
        return this.text(key)
      case 'MGET':
        return args.map((k) => {
          const value = this.entry(k)?.value
          return typeof value === 'string' ? value : null
        })
      case 'SET':
        return this.set(args)
      case 'INCR': {
        const next = Number(this.text(key) ?? 0) + 1
        this.entries.set(key, { value: String(next), until: this.entry(key)?.until })
        return next
      }
      case 'DEL':
        return args.filter((k) => this.entry(k) !== undefined && this.entries.delete(k)).length
      case 'EXPIRE':
        return this.expire(args)
      case 'TTL': {
        const entry = this.entry(key)
        if (!entry) return -2
        return entry.until === undefined ? -1 : Math.round((entry.until - Date.now()) / 1000)
      }
      case 'KEYS':
        if (key !== '*') throw new Error('ERR only KEYS * here')
        return [...this.entries.keys()].filter((k) => this.entry(k) !== undefined)
      case 'SADD': {
        if (args.length < 2) throw new Error("ERR wrong number of arguments for 'sadd' command")
        const members = this.members(key)
        const before = members.size
        for (const member of args.slice(1)) members.add(member)
        if (!before) this.entries.set(key, { value: members, until: this.entry(key)?.until })
        return members.size - before
      }
      case 'SREM': {
        const members = this.members(key)
        const removed = args.slice(1).filter((member) => members.delete(member)).length
        if (!members.size) this.entries.delete(key)
        return removed
      }
      case 'SMEMBERS':
        return [...this.members(key)]
      case 'SCARD':
        return this.members(key).size
      case 'SUNIONSTORE': {
        const all = new Set(args.slice(1).flatMap((k) => [...this.members(k)]))
        this.entries.delete(key)
        if (all.size) this.entries.set(key, { value: all })
        return all.size
      }
      default:
        throw new Error(`ERR unknown command '${name}'`)
    }
  }

  private set([key, value, ...options]: string[]): Reply {
    let until: number | undefined
    let only: string | undefined
    while (options.length) {
      const option = options.shift()!.toUpperCase()
      if ((option === 'NX' || option === 'XX') && !only) only = option
      else if (option === 'EX' && Number(options[0]) > 0) until = Date.now() + Number(options.shift()) * 1000
      else throw new Error('ERR syntax error')
    }
    const there = this.entry(key) !== undefined
    if ((only === 'NX' && there) || (only === 'XX' && !there)) return null
    this.entries.set(key, { value, until })
    return 'OK'
  }

  private expire([key, seconds, option, ...rest]: string[]): Reply {
    if (rest.length || (option !== undefined && option.toUpperCase() !== 'NX') || !Number.isInteger(Number(seconds))) throw new Error('ERR syntax error')
    const entry = this.entry(key)
    if (!entry || (option && entry.until !== undefined)) return 0
    entry.until = Date.now() + Number(seconds) * 1000
    return 1
  }
}
