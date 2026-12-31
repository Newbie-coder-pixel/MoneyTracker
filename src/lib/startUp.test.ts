import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { untilUsable } from './startUp'

/** A promise that the test settles. */
function open() {
  let resolve = () => {}
  let reject: (e: Error) => void = () => {}
  const promise = new Promise<void>((yes, no) => ([resolve, reject] = [yes, no]))
  return { promise, resolve, reject }
}
const done = async () => undefined
const PATIENCE = 2000

describe('when the app can be shown', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })
  /** What has become of it by now. */
  const watch = (start: Promise<void>) => {
    const seen = { state: 'waiting' }
    start.then(
      () => (seen.state = 'shown'),
      () => (seen.state = 'failed'),
    )
    return seen
  }

  it('is after the preparations and the tasks, one after the other', async () => {
    const [prepare, tasks] = [open(), open()]
    const runTasks = vi.fn(() => tasks.promise)
    const start = watch(untilUsable(() => prepare.promise, runTasks, PATIENCE))
    await vi.advanceTimersByTimeAsync(60_000)
    expect([start.state, runTasks.mock.calls.length]).toEqual(['waiting', 0])
    prepare.resolve()
    await vi.advanceTimersByTimeAsync(PATIENCE - 1)
    expect([start.state, runTasks.mock.calls.length]).toEqual(['waiting', 1])
    tasks.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(start.state).toBe('shown')
  })

  it('does not wait for tasks that take long, and a failure after that is only logged', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const tasks = open()
    const start = watch(untilUsable(done, () => tasks.promise, PATIENCE))
    await vi.advanceTimersByTimeAsync(PATIENCE)
    expect(start.state).toBe('shown')
    tasks.reject(new Error('late'))
    await vi.advanceTimersByTimeAsync(0)
    expect(start.state).toBe('shown')
    expect(log).toHaveBeenCalledTimes(1)
  })

  it('is never when something fails before that', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const fail = () => Promise.reject(new Error('broken'))
    const tasks = vi.fn(done)
    const starts = [watch(untilUsable(fail, tasks, PATIENCE)), watch(untilUsable(done, fail, PATIENCE))]
    await vi.advanceTimersByTimeAsync(0)
    expect(starts.map((s) => s.state)).toEqual(['failed', 'failed'])
    expect(tasks).not.toHaveBeenCalled()
  })
})
