import { onTransactionsChanged } from '../../db/events'
import { clearReminders, upsertReminder } from '../../db/reminders'
import { db } from '../../db/schema'
import { getSettings } from '../../db/settings'
import { t } from '../../i18n'
import { upcomingBills } from '../../lib/bills'
import { addDays, dateFromKey, formatDayShort, todayKey } from '../../lib/dates'
import { formatRupiah } from '../../lib/money'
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
  const keep = { bill: new Set<string>(), credit: new Set<string>() }
  for (const bill of bills) {
    const isCredit = bill.kind === 'credit'
    const showFrom = addDays(bill.date, isCredit ? -3 : -1)
    if (showFrom > today) continue
    const kind = isCredit ? 'credit' : 'bill'
    // Overdue is a new reminder every day: dismissing it lasts until tomorrow, paying ends it.
    const refId = bill.overdue ? `${bill.key}:overdue:${today}` : bill.key
    keep[kind].add(refId)
    const when = bill.date === today ? m.whenToday : bill.date === addDays(today, 1) ? m.whenTomorrow : formatDayShort(bill.date)
    await upsertReminder({
      kind,
      refId,
      title: bill.overdue
        ? m.creditOverdueTitle(bill.name, formatDayShort(bill.date), bill.carriedOver)
        : isCredit
          ? m.creditTitle(bill.name, when)
          : m.billTitle(bill.name, when),
      body: isCredit ? m.creditBody(formatRupiah(bill.amount)) : m.billBody(formatRupiah(bill.amount)),
      dueAt: bill.overdue ? at(addDays(bill.date, 1), '00:00') : at(showFrom, '08:00'),
      link: isCredit ? `/lainnya/dompet/${bill.refId}` : '/lainnya/rutin',
    })
  }
  await clearReminders('bill', keep.bill)
  await clearReminders('credit', keep.credit)

  // Daily: counts only transactions entered by hand today, whatever their date (FR-8.1a).
  const startOfDay = at(today, '00:00')
  const loggedToday = txs.some((tx) => tx.createdAt >= startOfDay && !tx.recurringId)
  const due = now.getTime() >= at(today, settings.dailyReminderTime)
  if (due && !loggedToday) {
    await upsertReminder({
      kind: 'daily',
      refId: today,
      title: m.dailyTitle,
      body: m.dailyBody,
      dueAt: at(today, settings.dailyReminderTime),
      link: '/?add=expense',
    })
  }
  // Older daily reminders, or today's once something was logged, are no longer relevant.
  await clearReminders('daily', new Set(due && !loggedToday ? [today] : []))
})

onTransactionsChanged(() => void refreshReminders())
