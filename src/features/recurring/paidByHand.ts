import { showToast } from '../../components/toast'
import { markPaid, unmarkPaid } from '../../db/recurring'
import type { DateKey } from '../../db/types'
import { t } from '../../i18n'
import { schedulePushUpdate } from '../../pwa/push'
import { refreshReminders } from '../reminders/refresh'

/** The reminders follow, in the app and on the push server: there is a bill less, or it is back. */
function remindersFollow() {
  void refreshReminders()
  schedulePushUpdate()
}

/**
 * "Sudah dibayar" on a bill that isn't recorded yet (FR-4.5), with "Urungkan" for 5 seconds; after that
 * Transaksi Rutin has "Batalkan". False when that date was recorded or skipped in the meantime: then
 * there is nothing to say, and the list has changed already.
 */
export async function skipPaidBill(recurringId: string, date: DateKey): Promise<boolean> {
  const id = await markPaid(recurringId, date)
  if (!id) return false
  remindersFollow()
  showToast(t().safe.paidDone, { duration: 5000, action: { label: t().transaction.undo, onClick: () => void bringBackBill(id) } })
  return true
}

/** "Urungkan" and "Batalkan": the bill is there again, and its schedule records it on its date. */
export async function bringBackBill(occurrenceId: string): Promise<void> {
  await unmarkPaid(occurrenceId)
  remindersFollow()
}
