import { useEffect, useState, useSyncExternalStore } from 'react'
import type { DateKey } from '../db/types'
import { toDateKey, todayKey } from '../lib/dates'
import { onDayChange } from '../lib/dayWatch'

/**
 * Today's local date. The component renders again when it changes, because the app can stay
 * open past midnight. Components use this instead of `todayKey()`, and list it in the
 * dependencies of a memo or live query that needs it.
 */
export function useToday(): DateKey {
  return useSyncExternalStore(onDayChange, () => todayKey())
}

/**
 * The moment a new entry was started, for the date and time it gets by default. A form left
 * open while `untouched` starts on the day it is really used; once something is filled in,
 * midnight doesn't change it any more.
 */
export function useStartedAt(untouched: boolean): Date {
  const [startedAt, setStartedAt] = useState(() => new Date())
  useEffect(() => {
    if (!untouched) return
    const restartOnNewDay = () => {
      const now = new Date()
      setStartedAt((at) => (toDateKey(at) === toDateKey(now) ? at : now))
    }
    restartOnNewDay()
    return onDayChange(restartOnNewDay)
  }, [untouched])
  return startedAt
}

/** State that follows `fallback` (often derived from today) until the user sets a value. */
export function useDefaulted<T>(fallback: T, initial?: T): [T, (value: T) => void] {
  const [value, setValue] = useState(initial)
  return [value ?? fallback, setValue]
}
