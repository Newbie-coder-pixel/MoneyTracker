import { computeBalances } from '../lib/balance'
import { formatDayShort, todayKey } from '../lib/dates'
import { isPerson } from '../lib/people'
import { isActiveSchedule } from '../lib/recurring'
import { amountProblem, dateProblem, debtProblem, MIN_DATE, walletProblem, type WalletUse } from '../lib/validation'
import { t } from '../i18n'
import { newId } from './ids'
import { db } from './schema'
import type { DateKey, Transaction, Wallet } from './types'

export type WalletDraft = Omit<Wallet, 'id' | 'createdAt' | 'archived' | 'order'>

/** Saves a wallet of the user or a person (FR-11.1). Who had no debt yet gets no date that leaves older transactions out (FR-11.2). */
export async function saveWallet(draft: WalletDraft, existingId?: string, today = todayKey()): Promise<string> {
  const person = isPerson(draft)
  if (!draft.name.trim()) throw new Error(t().errors[person ? 'personNameRequired' : 'walletNameRequired'])
  // The opening balance of a card is its debt (FR-3.7).
  const debt = draft.type === 'credit' ? 0 - draft.initialBalance : 0
  const initialDate = person && !draft.initialBalance ? MIN_DATE : draft.initialDate
  const problem = amountProblem(draft.initialBalance, draft.creditLimit) ?? debtProblem(debt) ?? dateProblem(initialDate)
  if (problem) throw new Error(problem)
  // The opening balance counts from today on, whatever its date (FR-3.2).
  if (initialDate > today) throw new Error(t().errors[person ? 'futureDebtDate' : 'futureOpeningDate'])
  const clean: WalletDraft = {
    ...draft,
    initialDate,
    name: draft.name.trim(),
    // Only credit cards carry limit and billing days (FR-3.7).
    ...(draft.type === 'credit' ? {} : { creditLimit: undefined, statementDay: undefined, dueDay: undefined }),
    ...(person ? { includeInTotal: false } : { payLater: undefined }),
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

/** Of the user's own: with only people left there is nowhere to record anything. */
async function activeCount(): Promise<number> {
  return (await db.wallets.toArray()).filter((w) => !w.archived && !isPerson(w)).length
}

/**
 * Why a wallet can't be archived right now, or null (FR-3.8). Besides an empty balance it
 * needs nothing that would still change it: no active schedule and no "Terjadwal" transaction,
 * on either side of a transfer.
 */
export async function archiveBlocker(id: string, today = todayKey()): Promise<string | null> {
  const wallet = await db.wallets.get(id)
  if (!wallet) return t().errors.walletNotFound
  const person = isPerson(wallet)
  if (!person && (await activeCount()) <= 1) return t().errors.oneActiveWallet
  const uses = (row: { walletId: string; toWalletId?: string }) => row.walletId === id || row.toWalletId === id
  const schedules = (await db.recurring.toArray()).filter((r) => uses(r.template) && isActiveSchedule(r))
  if (schedules.length) return t().errors.walletHasSchedule(schedules.map((r) => r.name).join(', '))
  const balance = await balanceOf(id, today)
  if (wallet.type === 'credit' && balance < 0) return t().errors.payCardFirst
  if (balance !== 0) return t().errors[person ? 'settleFirst' : 'zeroBalanceFirst']
  const scheduled = await db.transactions.where('date').above(today).filter(uses).first()
  if (!scheduled) return null
  const date = formatDayShort(scheduled.date)
  return person ? t().errors.personHasScheduled(wallet.name, date) : t().errors.walletHasScheduled(date)
}

/** Why nothing new can be recorded in these wallets right now, or null (`walletProblem`). */
export async function walletBlocker(use: WalletUse): Promise<string | null> {
  return walletProblem(use, await db.wallets.toArray())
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
  const wallet = await db.wallets.get(id)
  if (!wallet) return
  const person = isPerson(wallet)
  if (!(await canDeleteWallet(id))) throw new Error(person ? t().errors.personInUse(wallet.name) : t().errors.walletInUse)
  if (!person && !wallet.archived && (await activeCount()) <= 1) throw new Error(t().errors.oneActiveWallet)
  await db.wallets.delete(id)
}
