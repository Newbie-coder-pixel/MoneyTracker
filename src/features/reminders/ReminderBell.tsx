import { useLiveQuery } from 'dexie-react-hooks'
import { Bell } from 'lucide-react'
import { Link } from 'react-router'
import { db } from '../../db/schema'
import { useToday } from '../../hooks/useToday'
import { useT } from '../../i18n/useT'

/** Header bell with a badge of active, due reminders (FR-8.10). */
export function ReminderBell() {
  const today = useToday()
  const count = useLiveQuery(
    () =>
      db.reminders
        .where('status')
        .equals('active')
        .filter((r) => r.dueAt <= Date.now())
        .count(),
    [today],
  )
  const t = useT()
  return (
    <Link
      to="/pengingat"
      aria-label={t.reminders.bell(count ?? 0)}
      className="relative grid size-11 shrink-0 place-items-center rounded-full glass text-text active:bg-surface-muted"
    >
      <Bell className="size-5" strokeWidth={1.75} aria-hidden="true" />
      {!!count && (
        <span className="absolute -top-1 -right-1 grid h-5 min-w-5 place-items-center rounded-full bg-expense px-1 text-[11px] font-bold text-on-expense">
          {count > 9 ? '9+' : count}
        </span>
      )}
    </Link>
  )
}
