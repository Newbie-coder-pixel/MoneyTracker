import { t } from '../../i18n'

/** "5 mnt lalu" for a moment in ms. `now` is for one that goes by another clock than the phone's. */
export function howLongAgo(moment: number, now = Date.now()): string {
  const m = t().reminders
  const minutes = Math.round((now - moment) / 60_000)
  if (minutes < 1) return m.justNow
  if (minutes < 60) return m.minutesAgo(minutes)
  if (minutes < 24 * 60) return m.hoursAgo(Math.round(minutes / 60))
  return m.daysAgo(Math.round(minutes / (24 * 60)))
}
