import { useEffect, useLayoutEffect, useState } from 'react'
import { Outlet } from 'react-router'
import { followPin, useLockState } from '../components/lockState'
import { PageLoading } from '../components/PageLoading'
import { ToastViewport } from '../components/ToastViewport'
import { RouteProgress } from '../components/TopProgress'
import { useDelayed } from '../components/useDelayed'
import { useSettings } from '../db/settings'
import { useKeptScroll } from '../hooks/useKeptScroll'
import { AmountsHidden } from '../hooks/useMoney'
import { useLang } from '../i18n/useT'
import { Onboarding } from '../features/onboarding/Onboarding'
import { refreshReminders } from '../features/reminders/refresh'
import { PinLockScreen } from '../features/security/PinLockScreen'
import { TransactionSheet } from '../features/transactions/TransactionSheet'
import { UpdateBanner } from '../pwa/UpdateBanner'
import { AppError } from './ErrorScreen'
import { startApp } from './startup'

/** How often an open app re-checks due reminders (the daily one becomes due at a set time). */
const REMINDER_REFRESH_MS = 5 * 60 * 1000
/** After this long without an answer from the database, it says so instead of going on loading. An iPhone sometimes never answers. */
const START_LIMIT_MS = 15 * 1000

/**
 * Wraps every route: startup tasks (and a watch for the next day), then PIN lock (FR-10.2)
 * → onboarding (FR-10.4) → the app with its transaction sheet (?add= / ?edit=) and toasts.
 * Before the first unlock there is nothing but the lock. Later on it comes over the app.
 * A start that failed ends at the error screen, from where the app can be opened all the same.
 */
export function RootLayout() {
  const [phase, setPhase] = useState<'starting' | 'ready' | 'failed'>('starting')
  const settings = useSettings()
  const lock = useLockState()
  /** The app was open before, so a lock goes over it instead of in its place. */
  const [opened, setOpened] = useState(false)
  if (lock === 'open' && !opened) setOpened(true)
  const lang = useLang()

  const hasPin = settings && !!settings.pinHash
  useLayoutEffect(() => {
    if (hasPin !== undefined) followPin(hasPin)
  }, [hasPin])

  useEffect(() => {
    // Who opened the app already, although the start took too long, stays in it.
    const stop = startApp((result) => setPhase((now) => (now === 'starting' ? result : now)))
    const timer = setInterval(() => void refreshReminders(), REMINDER_REFRESH_MS)
    return () => {
      stop()
      clearInterval(timer)
    }
  }, [])

  const starting = phase === 'starting' || !settings || lock === 'unknown'
  const tooLong = useDelayed(starting, START_LIMIT_MS)
  if (phase === 'failed' || tooLong) return <AppError onOpen={() => setPhase('ready')} />
  return (
    <>
      {/* One loading line for the whole app, outside the keyed part, so neither the end of
          startup nor a language switch restarts it. */}
      <RouteProgress force={starting} />
      {starting ? (
        <div className="min-h-dvh bg-bg">
          <PageLoading />
        </div>
      ) : (
        <>
          {/* Keyed by language: a switch remounts every screen, so no text, date or number
              formatted in the old language can survive in state or a memo. */}
          {opened && (
            <AmountsHidden key={lang} value={settings.hideBalance}>
              {settings.onboarded ? <Screens /> : <Onboarding />}
            </AmountsHidden>
          )}
          {lock === 'locked' && <PinLockScreen settings={settings} />}
        </>
      )}
    </>
  )
}

function Screens() {
  useKeptScroll()
  return (
    <>
      <Outlet />
      <TransactionSheet />
      <ToastViewport />
      <UpdateBanner />
    </>
  )
}
