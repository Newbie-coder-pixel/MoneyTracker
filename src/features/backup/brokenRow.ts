import { db } from '../../db/schema'
import type { BrokenRow } from '../../lib/backup'
import { formatDayShortYear, isDateKey } from '../../lib/dates'
import type { Money } from '../../lib/money'

type Fields = Record<string, unknown>

const fieldsOf = (value: unknown) => (value && typeof value === 'object' ? value : {}) as Fields

/**
 * How the user can recognise a row that no backup can hold: its date, amount and name. The
 * broken part may be one of them, so that is shown the way it is stored, unless amounts are hidden.
 */
export function brokenRowLabel({ row, index }: BrokenRow, money: Money): string {
  const { date, period, amount, template, name, title, note, key } = fieldsOf(row)
  const sum = amount ?? fieldsOf(template).amount
  const parts = [isDateKey(date) ? formatDayShortYear(date) : (date ?? period), Number.isFinite(sum) || (money.hidden && sum) ? money.rupiah(sum as number) : sum, name || title || note || key]
  return parts.filter((part) => (typeof part === 'string' && part) || typeof part === 'number').join(' • ') || `#${index + 1}`
}

/** Where the user can correct it; undefined for a table that has no screen of its own. */
export async function brokenRowPath({ table, row }: BrokenRow): Promise<string | undefined> {
  const { id: ownId, linkedId, type } = fieldsOf(row)
  // An admin fee is corrected in its transfer, as in Riwayat: saved on its own, it would come loose from it.
  const inTransfer = table === 'transactions' && typeof linkedId === 'string' && (await db.transactions.get(linkedId))
  const id = encodeURIComponent(String(inTransfer ? linkedId : ownId))
  switch (table) {
    case 'transactions':
      return `?edit=${id}`
    case 'wallets':
      return `/lainnya/${type === 'person' ? 'utang' : 'dompet'}/${id}/ubah`
    case 'recurring':
      return `/lainnya/rutin/${id}`
    case 'categories':
      return '/lainnya/kategori'
    case 'budgets':
      return '/lainnya/budget'
    case 'settings':
      return '/lainnya/pengaturan'
  }
}
