import { useLiveQuery } from 'dexie-react-hooks'
import { Bell, CalendarClock, ChevronRight, DatabaseBackup, HandCoins, PieChart, Settings, Shapes, ShieldCheck, Wallet, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router'
import { AppHeader } from '../../components/AppHeader'
import { Spinner } from '../../components/Spinner'
import { usePendingPath } from '../../components/usePendingPath'
import { db } from '../../db/schema'
import { getSettings } from '../../db/settings'
import { useToday } from '../../hooks/useToday'
import { backupAgeDays, BACKUP_REMINDER_DAYS } from '../../lib/backup'
import { ReminderBell } from '../reminders/ReminderBell'
import { useT } from '../../i18n/useT'

type MenuItem = { to: string; label: string; description: string; icon: LucideIcon; badge?: string; dot?: boolean }

function MenuRow({ to, label, description, icon: Icon, badge, dot }: MenuItem) {
  const t = useT()
  const pending = usePendingPath(to)
  return (
    <li>
      <Link to={to} aria-busy={pending || undefined} className="flex min-h-16 items-center gap-4 px-4 py-3 active:bg-surface-muted">
        <span className="relative grid size-11 shrink-0 place-items-center rounded-[10px] border border-border bg-surface-muted">
          <Icon className="size-5" strokeWidth={1.75} aria-hidden="true" />
          {dot && (
            <span className="absolute -top-1 -right-1 size-3 rounded-full bg-expense ring-2 ring-surface">
              <span className="sr-only">{t.more.needsAttention}</span>
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 text-[15px] font-semibold">
            {label}
            {badge && <span className="rounded-full bg-expense-soft px-2 py-0.5 text-[11px] font-semibold text-expense">{badge}</span>}
          </span>
          <span className="block truncate text-[13px] text-text-muted">{description}</span>
        </span>
        {pending ? <Spinner className="size-4 text-text-muted" /> : <ChevronRight className="size-4 text-text-muted" aria-hidden="true" />}
      </Link>
    </li>
  )
}

function Group({ title, items }: { title: string; items: MenuItem[] }) {
  return (
    <section>
      <h2 className="mb-2 label-caps">{title}</h2>
      <ul className="card divide-y divide-border overflow-hidden">
        {items.map((item) => (
          <MenuRow key={item.to} {...item} />
        ))}
      </ul>
    </section>
  )
}

export function MorePage() {
  const today = useToday()
  const status = useLiveQuery(async () => {
    const [pending, settings, wallets] = await Promise.all([db.recurringOccurrences.where('status').equals('pending').count(), getSettings(), db.wallets.toArray()])
    const age = backupAgeDays(settings.lastBackupAt, wallets, Date.now())
    return { pending, backupStale: age !== null && age > BACKUP_REMINDER_DAYS }
  }, [today])
  const t = useT()
  const m = t.more

  return (
    <>
      <AppHeader title={m.title} eyebrow={m.eyebrow} actions={<ReminderBell />} />
      <main className="space-y-6 p-4">
        <Group
          title={m.finance}
          items={[
            { to: '/lainnya/budget', label: t.budget.title, description: m.budgetDesc, icon: PieChart },
            {
              to: '/lainnya/rutin',
              label: t.recurring.title,
              description: m.recurringDesc,
              icon: CalendarClock,
              badge: status?.pending ? m.pendingBadge(status.pending) : undefined,
            },
            { to: '/lainnya/dompet', label: t.wallets.title, description: m.walletsDesc, icon: Wallet },
            { to: '/lainnya/utang', label: t.people.title, description: m.peopleDesc, icon: HandCoins },
            { to: '/lainnya/kategori', label: t.categories.title, description: m.categoriesDesc, icon: Shapes },
          ]}
        />
        <Group
          title={m.dataSecurity}
          items={[
            { to: '/lainnya/backup', label: t.backup.title, description: m.backupDesc, icon: DatabaseBackup, dot: status?.backupStale },
            { to: '/pengingat', label: t.reminders.title, description: m.remindersDesc, icon: Bell },
            { to: '/lainnya/pengaturan', label: t.settings.title, description: m.settingsDesc, icon: Settings },
          ]}
        />

        <div className="flex items-center gap-3 rounded-xl border border-border bg-surface-muted px-4 py-3 text-[13px] text-text-muted">
          <ShieldCheck className="size-5 shrink-0 text-accent" aria-hidden="true" />
          <span>{m.localOnly}</span>
        </div>

        <p className="label-caps text-center">{m.version(__APP_VERSION__)}</p>
      </main>
    </>
  )
}
