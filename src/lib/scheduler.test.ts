import { describe, expect, it } from 'vitest'
import { readScheduler } from './scheduler'

const now = Date.UTC(2027, 0, 1, 12)
const MINUTE = 60_000

describe('readScheduler (FR-8.12)', () => {
  it('warns after 2 hours, by the clock of the server', () => {
    expect(readScheduler({ now, lastRun: now - 15 * MINUTE })).toEqual({ state: 'ran', lastRun: now - 15 * MINUTE, now, late: false })
    expect(readScheduler({ now, lastRun: now - 119 * MINUTE })).toMatchObject({ late: false })
    expect(readScheduler({ now, lastRun: now - 120 * MINUTE })).toMatchObject({ late: true })
  })

  it('is never a warning when nothing is known', () => {
    expect(readScheduler({ now, lastRun: null })).toEqual({ state: 'never' })
    for (const odd of [undefined, null, {}, [], 'x', { lastRun: now }, { now }, { now: 'x', lastRun: 1 }, { now, lastRun: 'x' }]) {
      expect(readScheduler(odd)).toEqual({ state: 'unknown' })
    }
  })
})
