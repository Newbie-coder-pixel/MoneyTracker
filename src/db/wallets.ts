import { computeBalances } from '../lib/balance'
import { formatDayShort, todayKey } from '../lib/dates'
import { isActiveSchedule } from '../lib/recurring'
import { t } from '../i18n'
import { newId } from './ids'
import { db } from './schema'
import type { DateKey, Transaction, TransactionType, Wallet } from './types'

export type WalletDraft = Omit<Wallet, 'id' | 'createdAt' | 'archived' | 'order'>

export async function saveWallet(draft: WalletDraft, existingId?: string, today = todayKey()): Promise<string> {
  if (!draft.name.trim()) throw new Error(t().errors.walletNameRequired)
  // The opening balance counts from today on, whatever its date (FR-3.2).
  if (draft.initialDate > today) throw new Error(t().errors.futureOpeningDate)
  const clean: WalletDraft = {
    ...draft,
    name: draft.name.trim(),
    // Only credit cards carry limit and billing days (FR-3.7).
    ...(draft.type === 'credit' ? {} : { creditLimit: undefined, statementDay: undefined, dueDay: undefined }),
  }
  if (existingId) {
    await db.wallets.update(existingId, clean)
    return existingId
  }
  const id = newId()
  const order = (await db.wallets.count()) + 1
  await db.wallets.add({ ...clean, id, archived: false, order, createdAt: Date.now() })
  return id
}

async function walletHasTransactions(id: string): Promise<boolean> {
  return (await db.transactions.where('walletId').equals(id).count()) > 0 || (await db.transactions.where('toWalletId').equals(id).count()) > 0
}

async function balanceOf(id: string, today: DateKey): Promise<number> {
  const [wallets, txs] = await Promise.all([db.wallets.toArray(), db.transactions.toArray()])
  return computeBalances(wallets, txs, today).get(id) ?? 0
}

async function activeCount(): Promise<number> {
  return (await db.wallets.toArray()).filter((w) => !w.archived).length
}

/**
 * Why a wallet can't be archived right now, or null (FR-3.8). Besides an empty balance it
 * needs nothing that would still change it: no active schedule and no "Terjadwal" transaction,
 * on either side of a transfer.
 */
export async function archiveBlocker(id: string, today = todayKey()): Promise<string | null> {
  const wallet = await db.wallets.get(id)
  if (!wallet) return t().errors.walletNotFound
  if ((await activeCount()) <= 1) return t().errors.oneActiveWallet
  const uses = (row: { walletId: string; toWalletId?: string }) => row.walletId === id || row.toWalletId === id
  const schedules = (await db.recurring.toArray()).filter((r) => uses(r.template) && isActiveSchedule(r))
  if (schedules.length) return t().errors.walletHasSchedule(schedules.map((r) => r.name).join(', '))
  const balance = await balanceOf(id, today)
  if (wallet.type === 'credit' && balance < 0) return t().errors.payCardFirst
  if (balance !== 0) return t().errors.zeroBalanceFirst
  const scheduled = await db.transactions.where('date').above(today).filter(uses).first()
  if (scheduled) return t().errors.walletHasScheduled(formatDayShort(scheduled.date))
  return null
}

/**
 * Why nothing new can be recorded in these wallets, or null: the source or a transfer's
 * destination is archived (FR-3.8) or gone, or both are the same.
 */
export async function walletBlocker({ type, walletId, toWalletId = '' }: { type: TransactionType; walletId: string; toWalletId?: string }): Promise<string | null> {
  if (type === 'transfer' && walletId === toWalletId) return t().validation.sameWallet
  for (const wallet of await db.wallets.bulkGet(type === 'transfer' ? [walletId, toWalletId] : [walletId])) {
    if (!wallet) return t().errors.walletNotFound
    if (wallet.archived) return t().errors.walletArchived(wallet.name)
  }
  return null
}

/**
 * The archived wallets these transactions belong to that aren't empty, with today's balance.
 * Changing an old transaction there can leave money nobody sees any more (FR-3.8).
 */
export async function archivedWithBalance(rows: Pick<Transaction, 'walletId' | 'toWalletId'>[], today = todayKey()): Promise<{ wallet: Wallet; balance: number }[]> {
  const ids = new Set(rows.flatMap((tx) => [tx.walletId, tx.toWalletId]))
  const archived = (await db.wallets.toArray()).filter((w) => w.archived && ids.has(w.id))
  if (!archived.length) return []
  const balances = computeBalances(archived, await db.transactions.toArray(), today)
  return archived.map((wallet) => ({ wallet, balance: balances.get(wallet.id) ?? 0 })).filter(({ balance }) => balance !== 0)
}

export async function archiveWallet(id: string): Promise<void> {
  const blocker = await archiveBlocker(id)
  if (blocker) throw new Error(blocker)
  await db.wallets.update(id, { archived: true })
}

export async function unarchiveWallet(id: string): Promise<void> {
  await db.wallets.update(id, { archived: false })
}

/** Only wallets without any transaction can be deleted; others are archived (FR-3.8). */
export async function canDeleteWallet(id: string): Promise<boolean> {
  return !(await walletHasTransactions(id)) && (await db.recurring.filter((r) => r.template.walletId === id || r.template.toWalletId === id).count()) === 0
}

export async function deleteWallet(id: string): Promise<void> {
  if (!(await canDeleteWallet(id))) throw new Error(t().errors.walletInUse)
  const wallet = await db.wallets.get(id)
  if (wallet && !wallet.archived && (await activeCount()) <= 1) throw new Error(t().errors.oneActiveWallet)
  await db.wallets.delete(id)
}
