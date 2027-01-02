import { showToast } from '../../components/toast'
import { deleteTransaction, restoreTransactions } from '../../db/transactions'
import { archivedWithBalance } from '../../db/wallets'
import { t } from '../../i18n'
import type { Money } from '../../lib/money'
import { archivedText, isPerson } from '../../lib/people'

/**
 * Deletes a transaction and says so, with "Urungkan" for 5 seconds (FR-1.6). When that leaves
 * money in an archived wallet, or a debt, the toast says how much (FR-3.8). So it does for a person.
 */
export async function deleteWithUndo(id: string): Promise<void> {
  const removed = await deleteTransaction(id)
  const left = await archivedWithBalance(removed)
  const m = t().transaction
  const inArchive = (money: Money) => left.map(({ wallet, balance }) => (isPerson(wallet) ? archivedText(wallet.name, balance, money, true) : m.leftInArchived(wallet.name, money.rupiah(balance))))
  const withAmounts = (money: Money) => [`${m.deleted}.`, ...inArchive(money)].join(' ')
  showToast(left.length ? withAmounts : m.deleted, {
    tone: left.length ? 'warning' : 'default',
    duration: 5000,
    action: { label: m.undo, onClick: () => void restoreTransactions(removed) },
  })
}
