import type { DateKey } from '../db/types'
import { todayKey } from './dates'

// The app can stay open for days, so "today" is not a fact of the page load. One watch
// (created in app/startup.ts) notices a new date: it refreshes every screen that shows
// something relative to today and runs the daily tasks for that date.

const listeners = new Set<() => void>()

/** Called when the local date has changed; screens subscribe through `useToday()`. */
export function onDayChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/**
 * `check()` compares the local date with the last one handled. On a new date it tells the
 * screens at once, then runs the daily tasks. Checks that come in during a run share it, so
 * there are never two at a time; a date that changes during a run gets its own run after it.
 * When the tasks fail the promise rejects and the next check tries again.
 */
export function createDayWatch(runDailyTasks: (today: DateKey) => Promise<void>, clock: () => DateKey = todayKey) {
  let shown = clock()
  let handled: DateKey | undefined
  let running: Promise<void> | undefined

  const run = async () => {
    for (let today = clock(); today !== handled; today = clock()) {
      await runDailyTasks(today)
      handled = today
    }
  }

  return {
    check(): Promise<void> {
      const today = clock()
      if (today !== shown) {
        shown = today
        listeners.forEach((notify) => notify())
      }
      running ??= run().finally(() => {
        running = undefined
      })
      return running
    },
  }
}
