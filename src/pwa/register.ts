import { useSyncExternalStore } from 'react'
import { registerSW } from 'virtual:pwa-register'

/**
 * Registers the service worker at startup — independent of any screen, so offline
 * support and push work from the very first visit (including during onboarding).
 */

let needRefresh = false
const listeners = new Set<() => void>()

export const updateServiceWorker = registerSW({
  onNeedRefresh() {
    needRefresh = true
    listeners.forEach((l) => l())
  },
  onRegisteredSW(_url, registration) {
    // Installed PWAs can stay open for days; check for a new version hourly.
    if (registration) setInterval(() => void registration.update(), 60 * 60 * 1000)
  },
})

/** If a new version doesn't take over within this time, the page is loaded again all the same. */
const TAKE_OVER_MS = 3000

/**
 * "Muat ulang" on the error screen, at another address when that is given. A new version that is
 * waiting may be what solves the problem, and its own banner can't be seen there, so it comes first.
 */
export async function reloadApp(path?: string): Promise<void> {
  if (path) window.history.replaceState(null, '', path)
  if (needRefresh) {
    void updateServiceWorker(true)
    await new Promise((resolve) => setTimeout(resolve, TAKE_OVER_MS))
  }
  window.location.reload()
}

/** True once a new version is installed and waiting (FR-10.6). */
export function useNeedRefresh(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => needRefresh,
  )
}
