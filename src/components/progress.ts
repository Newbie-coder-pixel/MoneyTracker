import { useSyncExternalStore } from 'react'

/**
 * App-wide "something is still loading" counter behind the line at the top of the
 * screen (TopProgress). Plain module state like the toasts, so actions, page loads
 * and non-React code can all report work without a context.
 */
let active = 0
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

/** Marks work as started; call the returned function once it is done (extra calls are ignored). */
export function beginProgress(): () => void {
  active++
  emit()
  let ended = false
  return () => {
    if (ended) return
    ended = true
    active--
    emit()
  }
}

/** Runs `work` with the top line showing while it is pending. */
export async function trackProgress<T>(work: () => Promise<T>): Promise<T> {
  const end = beginProgress()
  try {
    return await work()
  } finally {
    end()
  }
}

export function isProgressActive(): boolean {
  return active > 0
}

export function subscribeProgress(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useProgressActive(): boolean {
  return useSyncExternalStore(subscribeProgress, isProgressActive)
}
