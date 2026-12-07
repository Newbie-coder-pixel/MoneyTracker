import { useEffect, useState } from 'react'

/**
 * How long work may take before a loading indicator appears. Most saves and screen
 * loads finish well within this, and a spinner that flashes for a few milliseconds
 * reads as a glitch, so indicators only show when something really takes a while.
 */
export const LOADING_DELAY_MS = 150

/** `active`, but only once it has stayed true for `delay` ms; drops back at once. */
export function useDelayed(active: boolean, delay = LOADING_DELAY_MS): boolean {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (!active) return
    const timer = setTimeout(() => setShown(true), delay)
    return () => {
      clearTimeout(timer)
      // Reset for the next time, so it waits again instead of showing at once.
      setShown(false)
    }
  }, [active, delay])
  return active && shown
}
