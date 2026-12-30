import { checkBudgets } from '../db/budgets'
import { snapshotBeforeMigration } from '../db/migrationBackup'
import { processRecurring } from '../db/recurring'
import { ensureSeeded, syncSeedNames } from '../db/seed'
import { createDayWatch } from '../lib/dayWatch'
import { refreshReminders } from '../features/reminders/refresh'
import { syncPushOnOpen } from '../pwa/push'

/** How often an open app looks at the date. */
const DAY_CHECK_MS = 60 * 1000

/**
 * The daily tasks, at startup and on every new day in an app left open: recurring
 * catch-up (FR-7.4) → budgets for the new period, and those a "Terjadwal" transaction now
 * uses up → reminders/bell badge → push subscription re-sync (FR-8.11).
 */
const dayWatch = createDayWatch(async (today) => {
  await processRecurring(today)
  await checkBudgets([today])
  await refreshReminders()
  // Not awaited: it goes over the network, and the app works without it.
  void syncPushOnOpen()
})

let started: Promise<void> | null = null

/**
 * Runs once per page load (StrictMode-safe), in the order of PRD §5.3 "every time
 * the app opens" (the PIN lock is handled by the UI before data is shown):
 * migration safety copy → seed → the daily tasks above.
 */
export function runStartupTasks(): Promise<void> {
  started ??= (async () => {
    await snapshotBeforeMigration().catch((e) => console.error('Pre-migration snapshot failed', e))
    await ensureSeeded()
    // Default names follow this device's language (e.g. after a restore from another device).
    await syncSeedNames().catch((e) => console.error('Renaming defaults failed', e))
    await dayWatch.check()
    // Ask the browser not to evict our data when storage is low (FR-9.5).
    void navigator.storage?.persist?.()
  })().catch((e) => {
    // Startup work is best-effort; the app must still open.
    console.error('Startup task failed', e)
  })
  return started
}

/**
 * Keeps an open app on the current day: looks at the date every minute and whenever the
 * app comes back to the foreground. Daily tasks that failed are tried again the same way.
 * Returns a function that stops it.
 */
export function watchDay(): () => void {
  const check = () => void dayWatch.check().catch((e) => console.error('Daily tasks failed', e))
  const onVisibility = () => {
    if (document.visibilityState === 'visible') check()
  }
  const timer = setInterval(check, DAY_CHECK_MS)
  document.addEventListener('visibilitychange', onVisibility)
  return () => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', onVisibility)
  }
}
