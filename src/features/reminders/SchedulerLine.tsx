import { useEffect, useState } from 'react'
import { useT } from '../../i18n/useT'
import type { Scheduler } from '../../lib/scheduler'
import { askScheduler } from '../../pwa/push'
import { howLongAgo } from './howLongAgo'

/** How often it is asked again while the screen stays open. */
const CHECK_MS = 5 * 60 * 1000

/**
 * "Penjadwal terakhir jalan: …" (FR-8.12), asked again whenever the app comes back to the front or the connection
 * comes or goes. Only a run that really is long ago gives a warning: not knowing is no failure.
 */
export function SchedulerLine() {
  const m = useT().reminders.scheduler
  const [scheduler, setScheduler] = useState<Scheduler>()

  useEffect(() => {
    let gone = false
    const check = async () => {
      if (document.visibilityState !== 'visible') return
      const now = await askScheduler()
      if (!gone) setScheduler(now)
    }
    void check()
    const timer = setInterval(check, CHECK_MS)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('online', check)
    window.addEventListener('offline', check)
    return () => {
      gone = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('online', check)
      window.removeEventListener('offline', check)
    }
  }, [])

  const when = !scheduler ? m.checking : scheduler.state === 'ran' ? howLongAgo(scheduler.lastRun, scheduler.now) : m[scheduler.state]
  return (
    <div className="space-y-2">
      <p className="text-xs text-text-muted">{m.lastRan(when)}</p>
      {scheduler?.state === 'ran' && scheduler.late && <p className="rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm">{m.late}</p>}
    </div>
  )
}
