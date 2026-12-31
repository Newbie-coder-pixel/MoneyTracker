import { useLiveQuery } from 'dexie-react-hooks'
import { DatabaseBackup, X } from 'lucide-react'
import { Link } from 'react-router'
import { db } from '../../db/schema'
import { getSettings, setSetting } from '../../db/settings'
import { useToday } from '../../hooks/useToday'
import { backupAgeDays, BACKUP_REMINDER_DAYS } from '../../lib/backup'
import { useT } from '../../i18n/useT'

const SNOOZE_DAYS = 7

/**
 * Shown on Beranda when the last backup is older than 7 days (FR-9.4). After a restore of a file
 * that still has a PIN in it (FR-9.2) it says so instead, until that is closed: both ask for a new
 * backup, so there is never more than one.
 */
export function BackupBanner() {
  const today = useToday()
  const state = useLiveQuery(async () => {
    const [settings, wallets, txCount] = await Promise.all([getSettings(), db.wallets.toArray(), db.transactions.count()])
    // Never backed up: count from the first wallet's creation (≈ install time).
    const installedAt = wallets.length ? Math.min(...wallets.map((w) => w.createdAt)) : undefined
    const now = Date.now()
    const age = backupAgeDays(settings.lastBackupAt, installedAt, now)
    const due = txCount > 0 && age !== null && age > BACKUP_REMINDER_DAYS && !(settings.backupSnoozedUntil && settings.backupSnoozedUntil > now)
    return { due, age: age ?? 0, lastBackupAt: settings.lastBackupAt, pinInOldBackup: settings.pinInOldBackup }
  }, [today])
  const t = useT()
  const m = t.backup
  if (!state?.due && !state?.pinInOldBackup) return null
  const { pinInOldBackup, lastBackupAt, age } = state

  const close = () => (pinInOldBackup ? setSetting('pinInOldBackup', undefined) : setSetting('backupSnoozedUntil', Date.now() + SNOOZE_DAYS * 86_400_000))

  return (
    <section className="flex items-start gap-3 rounded-xl border border-expense/30 bg-expense-soft p-4">
      <DatabaseBackup className="mt-0.5 size-5 shrink-0 text-expense" aria-hidden="true" />
      <div className="flex-1">
        <p className="font-semibold">{pinInOldBackup ? m.oldFileTitle : lastBackupAt ? m.lastAgo(age) : m.neverBackedUp}</p>
        <p className="text-sm text-text-muted">{pinInOldBackup ? m.oldFileHint : m.bannerHint}</p>
        <Link to="/lainnya/backup" className="mt-2 inline-flex min-h-11 items-center rounded-full bg-primary px-4 text-sm font-semibold text-on-primary">
          {m.bannerButton}
        </Link>
      </div>
      <button type="button" aria-label={pinInOldBackup ? t.common.close : m.remindLater} onClick={() => void close()} className="-mt-2 -mr-2 grid size-11 place-items-center rounded-full">
        <X className="size-5" aria-hidden="true" />
      </button>
    </section>
  )
}
