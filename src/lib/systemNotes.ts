import type { Transaction } from '../db/types'
import { allMessages, t } from '../i18n'

/** The note as it is stored, or '' when there is none. Rows restored by an older version may lack one, or have something else there. */
export const storedNote = ({ note }: Pick<Transaction, 'note'>): string => (typeof note === 'string' ? note : '')

/**
 * Notes the app writes itself ("Biaya admin transfer" on a transfer's fee, "Penyesuaian
 * saldo" on an adjustment) are stored in the language that was active then. They are
 * shown in the current language, but only when the note is still exactly one of those
 * defaults; anything the user typed is shown as written.
 */
export function displayNote(tx: Pick<Transaction, 'type' | 'note' | 'linkedId'>): string {
  const note = storedNote(tx)
  if (!note) return ''
  if (tx.linkedId && allMessages().some((m) => m.transaction.adminFeeNote === note)) return t().transaction.adminFeeNote
  if (tx.type === 'adjustment' && allMessages().some((m) => m.transaction.adjustmentNote === note)) return t().transaction.adjustmentNote
  return note
}
