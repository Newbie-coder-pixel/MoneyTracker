import { describe, expect, it } from 'vitest'
import { beginProgress, isProgressActive, subscribeProgress, trackProgress } from './progress'

describe('progress counter', () => {
  it('stays active until every piece of work has ended', () => {
    const endA = beginProgress()
    const endB = beginProgress()
    expect(isProgressActive()).toBe(true)
    endA()
    expect(isProgressActive()).toBe(true)
    endB()
    expect(isProgressActive()).toBe(false)
  })

  it('ignores a second end of the same work', () => {
    const endA = beginProgress()
    const endB = beginProgress()
    endA()
    endA()
    expect(isProgressActive()).toBe(true)
    endB()
    expect(isProgressActive()).toBe(false)
  })

  it('ends tracked work even when it fails, and notifies listeners', async () => {
    let calls = 0
    const unsubscribe = subscribeProgress(() => calls++)
    await expect(trackProgress(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom')
    expect(isProgressActive()).toBe(false)
    expect(calls).toBe(2)
    unsubscribe()
  })
})
