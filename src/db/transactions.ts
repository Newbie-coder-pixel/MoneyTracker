import { toTimeKey, todayKey } from '../lib/dates'
import { t } from '../i18n'
import { overpaid, type Overpaid } from '../lib/balance'
import { isPerson } from '../lib/people'
import { storedNote } from '../lib/systemNotes'
import { amountProblem, NoteMissingError, noteProblem, validateTransaction, ValidationError } from '../lib/validation'
import { checkBudgets, type BudgetAlert } from './budgets'
import { emitManualTransactionSaved, emitTransactionsChanged } from './events'
import { newId } from './ids'
import { db } from './schema'
import { setSetting } from './settings'
import { ADMIN_FEE_CATEGORY_ID, type DateKey, type TimeKey, type Transaction, type TransactionType, type Wallet } from './types'
import { walletBlocker } from './wallets'

export interface TransactionDraft {
  type: Exclude<TransactionType, 'adjustment'>
  amount: number
  categoryId?: string
  walletId: string
  toWalletId?: string
  date: DateKey
  time: TimeKey
  note: string
  /** Transfer only: optional admin fee, stored as a linked "Biaya Admin" expense (FR-1.5). */
  adminFee?: number
}

export interface SaveResult {
  id: string
  alerts: BudgetAlert[]
}

/**
 * Creates or updates a transaction (and its admin-fee expense), then re-checks budgets.
 * A new one can't go into an archived wallet (FR-3.8); an old one there can still be corrected.
 */
export async function saveTransaction(draft: TransactionDraft, existingId?: string): Promise<SaveResult> {
  const error = validateTransaction(draft) ?? amountProblem(draft.adminFee) ?? (existingId ? null : await walletBlocker(draft))
  if (error) throw new ValidationError(error)
  const noteMissing = noteProblem(draft)
  if (noteMissing) throw new NoteMissingError(noteMissing)

  const now = Date.now()
  const id = existingId ?? newId()
  let previous: Transaction | undefined
  // Someone else's money is never the default for the next one (FR-11.4).
  const isOwn = !isPerson(await db.wallets.get(draft.walletId))

  await db.transaction('rw', db.transactions, db.settings, async () => {
    previous = existingId ? await db.transactions.get(existingId) : undefined
    const isTransfer = draft.type === 'transfer'

    const row: Transaction = {
      id,
      type: draft.type,
      amount: draft.amount,
      categoryId: isTransfer ? undefined : draft.categoryId,
      walletId: draft.walletId,
      toWalletId: isTransfer ? draft.toWalletId : undefined,
      date: draft.date,
      time: draft.time,
      note: draft.note.trim(),
      // Editing a generated transaction keeps its schedule link (FR-7.5).
      recurringId: previous?.recurringId,
      occurrenceDate: previous?.occurrenceDate,
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
    }
    await db.transactions.put(row)

    await db.transactions.where('linkedId').equals(id).delete()
    if (isTransfer && draft.adminFee && draft.adminFee > 0) {
      await db.transactions.add({
        id: newId(),
        type: 'expense',
        amount: draft.adminFee,
        categoryId: ADMIN_FEE_CATEGORY_ID,
        walletId: draft.walletId,
        date: draft.date,
        time: draft.time,
        note: t().transaction.adminFeeNote,
        linkedId: id,
        // Entered with its transfer: one that is made again by an edit is nothing new.
        createdAt: row.createdAt,
        updatedAt: now,
      })
    }
    if (isOwn) await setSetting('lastWalletId', draft.walletId)
  })

  // Only a new one is something logged today (FR-8.3).
  if (previous) emitTransactionsChanged()
  else emitManualTransactionSaved()
  return { id, alerts: await checkBudgets([previous?.date, draft.date]) }
}

/** Deletes a transaction and its linked admin fee; returns the rows so the toast can undo (FR-1.6). */
export async function deleteTransaction(id: string): Promise<Transaction[]> {
  const removed = await db.transaction('rw', db.transactions, async () => {
    const tx = await db.transactions.get(id)
    if (!tx) return []
    const linked = await db.transactions.where('linkedId').equals(id).toArray()
    await db.transactions.bulkDelete([id, ...linked.map((l) => l.id)])
    return [tx, ...linked]
  })
  emitTransactionsChanged()
  // The recurring occurrence stays, so catch-up won't recreate it (FR-7.8).
  await checkBudgets(removed.map((tx) => tx.date))
  return removed
}

export async function restoreTransactions(rows: Transaction[]): Promise<void> {
  await db.transactions.bulkPut(rows)
  emitTransactionsChanged()
  await checkBudgets(rows.map((tx) => tx.date))
}

/**
 * Same transaction again, today at the current time (FR-1.7). `note` is only for an old one that
 * lacks the note it needs now (FR-1.11); any other is copied with the note it has. Rejects with a
 * ValidationError when its wallet is archived or when there is no note at all.
 */
export async function duplicateTransaction(id: string, note: string): Promise<SaveResult | null> {
  const tx = await db.transactions.get(id)
  if (!tx || tx.type === 'adjustment') return null
  const fee = tx.type === 'transfer' ? await db.transactions.where('linkedId').equals(id).first() : undefined
  const now = new Date()
  const stored = storedNote(tx)
  return saveTransaction({
    type: tx.type,
    amount: tx.amount,
    categoryId: tx.categoryId,
    walletId: tx.walletId,
    toWalletId: tx.toWalletId,
    date: todayKey(now),
    time: toTimeKey(now),
    note: noteProblem({ type: tx.type, note: stored }) ? note : stored,
    adminFee: fee?.amount,
  })
}

/**
 * The people who would get or pay more than is still owed when this one is duplicated (FR-11.5). "Duplikat" saves
 * at once, so it asks about them first. With somebody who is archived it is refused anyway.
 */
export async function overpaidByCopy(id: string): Promise<Overpaid<Wallet>[]> {
  const original = await db.transactions.get(id)
  const people = (await db.wallets.toArray()).filter((w) => isPerson(w) && !w.archived && (w.id === original?.walletId || w.id === original?.toWalletId))
  if (!original || !people.length) return []
  const txs = await db.transactions.toArray()
  const today = todayKey()
  const copy = txs.filter((tx) => tx.id === id || tx.linkedId === id).map((tx) => ({ ...tx, date: today }))
  return overpaid(people, txs, copy, today, original, true)
}

/** Records the difference between app and real balance; excluded from charts (FR-3.4). */
export async function createAdjustment(walletId: string, delta: number, note = t().transaction.adjustmentNote): Promise<void> {
  if (delta === 0) return
  const now = new Date()
  await db.transactions.add({
    id: newId(),
    type: 'adjustment',
    amount: delta,
    walletId,
    date: todayKey(now),
    time: toTimeKey(now),
    note,
    createdAt: now.getTime(),
    updatedAt: now.getTime(),
  })
  emitTransactionsChanged()
}
