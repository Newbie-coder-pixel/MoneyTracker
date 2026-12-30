import { describe, expect, it } from 'vitest'
import { serial } from './serial'

describe('serial', () => {
  it('runs calls one after another, in order, and goes on after a failure', async () => {
    const log: string[] = []
    const save = serial(async (name: string) => {
      log.push(`${name} starts`)
      await new Promise((done) => setTimeout(done, 5))
      if (name === 'b') throw new Error('b failed')
      log.push(`${name} ends`)
      return name
    })
    const calls = [save('a'), save('b'), save('c')]
    const failed = expect(calls[1]).rejects.toThrow('b failed')
    expect(await calls[0]).toBe('a')
    await failed
    expect(await calls[2]).toBe('c')
    expect(log).toEqual(['a starts', 'a ends', 'b starts', 'c starts', 'c ends'])
  })
})
