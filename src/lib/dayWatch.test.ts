import { describe, expect, it, vi } from 'vitest'
import { createDayWatch, onDayChange } from './dayWatch'

/** Lets every pending promise callback run. */
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

/** A clock the test moves by hand, and daily tasks that finish only when told to. */
function setup(start = '2026-09-29') {
  const clock = { today: start }
  const runs: string[] = []
  let running = 0
  let mostAtOnce = 0
  let end: ((error?: Error) => void) | undefined
  const watch = createDayWatch(
    (today) => {
      runs.push(today)
      mostAtOnce = Math.max(mostAtOnce, ++running)
      return new Promise<void>((resolve, reject) => {
        end = (error) => {
          running--
          if (error) reject(error)
          else resolve()
        }
      })
    },
    () => clock.today,
  )
  const finish = async (error?: Error) => {
    end?.(error)
    await settle()
  }
  return { clock, runs, watch, finish, mostAtOnce: () => mostAtOnce }
}

describe('createDayWatch', () => {
  it('runs the daily tasks on the first check, then only when the date changes', async () => {
    const { clock, runs, watch, finish } = setup()
    const first = watch.check()
    await finish()
    await first
    await watch.check()
    await watch.check()
    expect(runs).toEqual(['2026-09-29'])

    clock.today = '2026-09-30'
    const next = watch.check()
    await finish()
    await next
    await watch.check()
    expect(runs).toEqual(['2026-09-29', '2026-09-30'])
  })

  it('never runs twice at once, however many checks come in', async () => {
    const { runs, watch, finish, mostAtOnce } = setup()
    const checks = [watch.check(), watch.check(), watch.check()]
    expect(runs).toHaveLength(1)
    await finish()
    await Promise.all(checks)
    expect(runs).toHaveLength(1)
    expect(mostAtOnce()).toBe(1)
  })

  it('runs again, afterwards, when the date changes during a run', async () => {
    const { clock, runs, watch, finish, mostAtOnce } = setup()
    const first = watch.check()
    clock.today = '2026-09-30'
    const second = watch.check()
    expect(runs).toEqual(['2026-09-29'])
    await finish()
    expect(runs).toEqual(['2026-09-29', '2026-09-30'])
    await finish()
    await Promise.all([first, second])
    expect(runs).toHaveLength(2)
    expect(mostAtOnce()).toBe(1)
  })

  it('tries again on the next check when the tasks failed', async () => {
    const { runs, watch, finish } = setup()
    const failed = expect(watch.check()).rejects.toThrow('storage busy')
    await finish(new Error('storage busy'))
    await failed
    const retry = watch.check()
    await finish()
    await retry
    await watch.check()
    expect(runs).toEqual(['2026-09-29', '2026-09-29'])
  })

  it('runs once after several days asleep, and also when the clock was set back', async () => {
    const { clock, runs, watch, finish } = setup()
    for (const day of ['2026-09-29', '2026-10-03', '2026-10-01']) {
      clock.today = day
      const check = watch.check()
      await finish()
      await check
    }
    expect(runs).toEqual(['2026-09-29', '2026-10-03', '2026-10-01'])
  })

  it('tells the screens about a new day at once, without waiting for the tasks', async () => {
    const { clock, watch, finish } = setup()
    const screen = vi.fn()
    const stop = onDayChange(screen)
    void watch.check()
    expect(screen).not.toHaveBeenCalled() // they opened on this day already

    clock.today = '2026-09-30'
    void watch.check()
    void watch.check()
    expect(screen).toHaveBeenCalledTimes(1)

    stop()
    clock.today = '2026-10-01'
    void watch.check()
    expect(screen).toHaveBeenCalledTimes(1)
    await finish()
  })
})
