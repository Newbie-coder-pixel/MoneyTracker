import { useLiveQuery } from 'dexie-react-hooks'
import { BellOff, BellRing, CalendarPlus, CheckCheck, ChevronRight, Send, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { AppHeader } from '../../components/AppHeader'
import { AsyncButton } from '../../components/AsyncButton'
import { downloadFile } from '../../components/download'
import { PageLoading } from '../../components/PageLoading'
import { SaveBar } from '../../components/SaveBar'
import { Spinner } from '../../components/Spinner'
import { useDelayed } from '../../components/useDelayed'
import { beginProgress } from '../../components/progress'
import { TimeWheel } from '../../components/TimeWheel'
import { showToast } from '../../components/toast'
import { setReminderStatus } from '../../db/reminders'
import { db } from '../../db/schema'
import { setSetting, useSettings } from '../../db/settings'
import type { Reminder } from '../../db/types'
import { useToday } from '../../hooks/useToday'
import { buildIcs } from '../../lib/ics'
import { todayKey } from '../../lib/dates'
import { isIOS, isStandalone } from '../../pwa/install-prompt'
import { notificationStatus } from '../../pwa/notifications'
import { disablePush, enablePush, pushUpdate, sendTestPush } from '../../pwa/push'
import { refreshReminders } from './refresh'
import { t } from '../../i18n'
import { rich } from '../../i18n/rich'
import { useT } from '../../i18n/useT'

/** Chip colour per kind; the label is `reminders.kinds[kind]`. */
const KIND_CLASS: Record<Reminder['kind'], string> = {
  daily: 'bg-income-soft text-income',
  bill: 'bg-surface-muted text-text',
  credit: 'bg-expense-soft text-expense',
  budget: 'bg-warning-soft text-warning',
  backup: 'bg-surface-muted text-text-muted',
}

function relative(ms: number): string {
  const m = t().reminders
  const minutes = Math.round((Date.now() - ms) / 60_000)
  if (minutes < 1) return m.justNow
  if (minutes < 60) return m.minutesAgo(minutes)
  if (minutes < 24 * 60) return m.hoursAgo(Math.round(minutes / 60))
  return m.daysAgo(Math.round(minutes / (24 * 60)))
}

export function RemindersPage() {
  const settings = useSettings()
  const today = useToday()
  const reminders = useLiveQuery(
    async () => (await db.reminders.where('status').equals('active').toArray()).filter((r) => r.dueAt <= Date.now()).sort((a, b) => b.dueAt - a.dueAt),
    [today],
  )
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [draftTime, setDraftTime] = useState<string | null>(null)
  const msg = useT()
  const m = msg.reminders
  const status = notificationStatus()
  const pushOn = !!settings?.pushEnabled && status === 'granted'
  const pushSpinner = useDelayed(busy)

  // Push asks the OS for permission and registers with the server right away, like
  // the biometric switch in Pengaturan, so it isn't part of "Simpan perubahan".
  const togglePush = async () => {
    if (busy) return
    setBusy(true)
    setMessage(null)
    const end = beginProgress()
    try {
      if (pushOn) {
        await disablePush()
        showToast(m.pushOff)
      } else {
        const result = await enablePush()
        if (result.ok) showToast(m.pushOn)
        else setMessage([m.failures[result.reason], result.detail].filter(Boolean).join(' '))
      }
    } finally {
      setBusy(false)
      end()
    }
  }

  const timeDirty = !!settings && !!draftTime && draftTime !== settings.dailyReminderTime
  const saveTime = async () => {
    if (!draftTime) return
    await setSetting('dailyReminderTime', draftTime)
    await refreshReminders()
    await pushUpdate().catch(() => undefined)
    setDraftTime(null)
    showToast(m.dailyAt(draftTime))
  }

  const exportIcs = async () => {
    const schedules = (await db.recurring.toArray()).filter((r) => !r.paused && r.template.type === 'expense')
    const ics = buildIcs({
      dailyTime: settings?.dailyReminderTime,
      startDate: todayKey(),
      schedules: schedules.map((r) => ({
        uid: r.id,
        title: r.name,
        startDate: r.startDate,
        frequency: r.frequency,
        interval: r.interval,
        dayOfWeek: r.dayOfWeek,
        dayOfMonth: r.dayOfMonth,
        monthOfYear: r.monthOfYear,
        endDate: r.endDate,
        maxCount: r.maxCount,
      })),
    })
    downloadFile(msg.ics.fileName, ics, 'text/calendar')
  }

  const statusChip =
    status === 'unsupported'
      ? { text: m.statuses.unsupported, className: 'bg-surface-muted text-text-muted' }
      : status === 'denied'
        ? { text: m.statuses.denied, className: 'bg-expense-soft text-expense' }
        : pushOn
          ? { text: m.statuses.on, className: 'bg-income-soft text-income' }
          : { text: m.statuses.off, className: 'bg-surface-muted text-text-muted' }

  return (
    <>
      <AppHeader title={m.title} back />
      <main className="space-y-4 p-4">
        <div className="flex items-center justify-between gap-2">
          <span className={`rounded-full px-3 py-1 text-[13px] font-semibold ${statusChip.className}`}>{m.status(statusChip.text)}</span>
          {!!reminders?.length && (
            <AsyncButton
              icon={<CheckCheck className="size-4" aria-hidden="true" />}
              spinnerClassName="size-4"
              onClick={() => Promise.all(reminders.map((r) => setReminderStatus(r.id, 'done')))}
              className="flex min-h-11 items-center gap-1 rounded-full px-3 text-sm font-semibold text-accent"
            >
              {m.markRead}
            </AsyncButton>
          )}
        </div>

        {reminders === undefined ? (
          <PageLoading />
        ) : reminders.length ? (
          <ul className="space-y-2">
            {reminders.map((r) => (
              <li key={r.id} className="rounded-xl border border-border bg-surface p-4">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-xs">
                      <span className={`rounded-full px-2 py-0.5 font-semibold ${KIND_CLASS[r.kind]}`}>{m.kinds[r.kind]}</span>
                      <span className="text-text-muted">{relative(r.dueAt)}</span>
                    </p>
                    <p className="mt-1 font-semibold">{r.title}</p>
                    <p className="text-sm text-text-muted">{r.body}</p>
                  </div>
                  <AsyncButton
                    icon={<X className="size-5" aria-hidden="true" />}
                    onClick={() => setReminderStatus(r.id, 'dismissed')}
                    aria-label={m.dismiss}
                    className="-mt-2 -mr-2 grid size-11 shrink-0 place-items-center rounded-full"
                  />
                </div>
                {r.link && (
                  <Link
                    to={r.link}
                    onClick={() => void setReminderStatus(r.id, 'done')}
                    className="mt-2 inline-flex min-h-11 items-center gap-1 rounded-full border border-border px-4 text-sm font-semibold"
                  >
                    {r.kind === 'daily' ? m.recordNow : m.open} <ChevronRight className="size-4" aria-hidden="true" />
                  </Link>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl border border-border bg-surface px-4 py-8 text-center text-sm text-text-muted">{m.none}</p>
        )}

        <section className="space-y-4 rounded-xl border border-border bg-surface p-4">
          <h2 className="text-base font-semibold">{m.settingsTitle}</h2>

          <label className="flex min-h-14 items-center gap-3">
            {pushOn ? <BellRing className="size-5" aria-hidden="true" /> : <BellOff className="size-5 text-text-muted" aria-hidden="true" />}
            <span className="flex-1">
              <span className="block font-medium">{m.devicePush}</span>
              <span className="block text-xs text-text-muted">{m.devicePushHint}</span>
            </span>
            {pushSpinner && <Spinner className="size-5 text-text-muted" />}
            <input
              type="checkbox"
              checked={pushOn}
              disabled={status === 'unsupported'}
              aria-busy={busy || undefined}
              onChange={() => void togglePush()}
              className="size-5 accent-primary"
            />
          </label>

          {isIOS() && !isStandalone() && (
            <p className="rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm">
              {rich(m.iosHint, { share: <b>{m.share}</b>, add: <b>{m.addToHome}</b> })}
            </p>
          )}
          {status === 'denied' && (
            <p className="rounded-xl border border-expense/30 bg-expense-soft px-4 py-3 text-sm">
              {m.blocked}
            </p>
          )}
          {message && (
            <p role="alert" className="rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm">
              {message}
            </p>
          )}

          <div className="text-sm">
            <p className="font-medium">{m.dailyTime}</p>
            <p className="text-xs text-text-muted">{m.dailyTimeHint}</p>
            {settings && (
              <div className="mt-2">
                <TimeWheel value={draftTime ?? settings.dailyReminderTime} onChange={setDraftTime} />
              </div>
            )}
          </div>

          {pushOn && (
            <AsyncButton
              icon={<Send className="size-5" aria-hidden="true" />}
              onClick={async () => showToast((await sendTestPush()) ? m.testSent : m.testFailed, { tone: 'default' })}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-border font-semibold"
            >
              {m.sendTest}
            </AsyncButton>
          )}

          <div className="border-t border-border pt-4">
            <p className="label-caps">{m.calendarBackup}</p>
            <p className="text-xs text-text-muted">{m.calendarHint}</p>
            <AsyncButton
              icon={<CalendarPlus className="size-5" aria-hidden="true" />}
              onClick={exportIcs}
              className="mt-2 flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-border font-semibold active:bg-surface-muted"
            >
              {m.addToCalendar}
            </AsyncButton>
          </div>
        </section>
      </main>
      <SaveBar dirty={timeDirty} onSave={saveTime} onDiscard={() => setDraftTime(null)} />
    </>
  )
}
