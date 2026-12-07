import { useCallback, useRef, useState } from 'react'
import { beginProgress } from './progress'
import { useDelayed } from './useDelayed'

/**
 * Runs one async action at a time for a button: a second tap while it runs is
 * ignored (no double saves), the top line shows while it is pending, and
 * `showSpinner` turns true only if it takes long enough to be worth showing.
 */
export function useAsyncAction() {
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const showSpinner = useDelayed(busy)

  const run = useCallback(async (action: () => unknown): Promise<void> => {
    if (running.current) return
    const result = action()
    if (!(result instanceof Promise)) return
    running.current = true
    setBusy(true)
    const end = beginProgress()
    try {
      await result
    } finally {
      running.current = false
      setBusy(false)
      end()
    }
  }, [])

  return { busy, showSpinner, run }
}
