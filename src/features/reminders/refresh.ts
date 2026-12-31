import { onTransactionsChanged } from '../../db/events'
import { clearReminders, upsertReminder, type ReminderInput } from '../../db/reminders'
import { db } from '../../db/schema'
import { getSettings } from '../../db/settings'
import { t } from '../../i18n'
import { upcomingBills } from '../../lib/bills'
import { addDays, dateFromKey, formatDayShort, todayKey } from '../../lib/dates'
import { moneyFor } from '../../lib/money'
import { serial } from '../../lib/serial'

/** Local epoch ms for a date at HH:mm. */
function at(date: string, time: string): number {
  const d = dateFromKey(date)
  const [h, m] = time.split(':').map(Number)
  d.setHours(h, m, 0, 0)
  return d.getTime()
}

/**
 * Rebuilds the in-app reminder center (FR-8.10), which works even without push:
 * bills H-1/H, credit cards H-3/H and every day once overdue (amounts are fine here —
 * this stays on the device), and the daily "not logged yet" reminder after the chosen
 * time. Texts are rewritten in the current language on every run, so a language switch
 * reaches open reminders. One at a time: the 5-minute timer, a save and a new day can ask
 * at the same moment, and a run for yesterday must not finish after the one for today.
 */
export const refreshReminders = serial(async (now: Date = new Date()): Promise<void> => {
  const today = todayKey(now)
  const m = t().reminders
  const [settings, recurring, occurrences, wallets, txs] = await Promise.all([
    getSettings(),
    db.recurring.toArray(),
    db.recurringOccurrences.toArray(),
    db.wallets.toArray(),
    db.transactions.toArray(),
  ])

  const handled = new Set(occurrences.filter((o) => o.status !== 'pending').map((o) => `${o.recurringId}:${o.date}`))
  const bills = upcomingBills({ recurring, handled, cards: wallets, txs }, today, 4)
  const wanted: ReminderInput[] = []
  for (const bill of bills) {
    const isCredit = bill.kind === 'credit'
    const showFrom = addDays(bill.date, isCredit ? -3 : -1)
    if (showFrom > today) continue
    // Stored with its amount: the reminder center hides it when the eye is closed (`Money.text`).
    const amount = moneyFor(false).rupiah(bill.amount)
    const when = bill.date === today ? m.whenToday : bill.date === addDays(today, 1) ? m.whenTomorrow : formatDayShort(bill.date)
    wanted.push({
      kind: isCredit ? 'credit' : 'bill',
      // Overdue is a new reminder every day: dismissing it lasts until tomorrow, paying ends it.
      refId: bill.overdue ? `${bill.key}:overdue:${today}` : bill.key,
      title: bill.overdue
        ? m.creditOverdueTitle(bill.name, formatDayShort(bill.date), bill.carriedOver)
        : isCredit
          ? m.creditTitle(bill.name, when)
          : m.billTitle(bill.name, when),
      body: isCredit ? m.creditBody(amount) : m.billBody(amount),
      dueAt: bill.overdue ? at(addDays(bill.date, 1), '00:00') : at(showFrom, '08:00'),
      link: isCredit ? `/lainnya/dompet/${bill.refId}` : '/lainnya/rutin',
    })
  }

  // Daily: counts only transactions entered by hand today, whatever their date (FR-8.1a).
  const startOfDay = at(today, '00:00')
  const loggedToday = txs.some((tx) => tx.createdAt >= startOfDay && !tx.recurringId)
  if (!loggedToday && now.getTime() >= at(today, settings.dailyReminderTime)) {
    wanted.push({
      kind: 'daily',
      refId: today,
      title: m.dailyTitle,
      body: m.dailyBody,
      dueAt: at(today, settings.dailyReminderTime),
      link: '/?add=expense',
    })
  }
  // One transaction, so that the bell and the reminder center follow once, not after every single reminder.
  await db.transaction('rw', db.reminders, async () => {
    for (const reminder of wanted) await upsertReminder(reminder)
    // What isn't wanted any more: a paid bill, and the daily one of yesterday or once something was logged.
    for (const kind of ['bill', 'credit', 'daily'] as const) await clearReminders(kind, new Set(wanted.filter((r) => r.kind === kind).map((r) => r.refId)))
  })
})

onTransactionsChanged(() => void refreshReminders())
