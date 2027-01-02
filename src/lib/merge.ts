import type { DateKey, RecurringOccurrence, SettingKey, SettingRow, Transaction, Wallet } from '../db/types'
import { rowKeys, type AppData, type BackupTable } from './backup'
import { isPerson } from './people'
import { occurrenceKey } from './recurring'

/** Whose opening balance a wallet gets; the amount and its date always go together. */
export type OpeningChoice = 'phone' | 'backup'
/** By wallet id. */
export type OpeningChoices = Record<string, OpeningChoice>

export interface Opening {
  initialBalance: number
  initialDate: DateKey
}

export interface OpeningConflict {
  id: string
  name: string
  /** Then it is about what was owed already when the person was added (FR-11.2). */
  person: boolean
  phone: Opening
  backup: Opening
}

const opening = ({ initialBalance, initialDate }: Opening): Opening => ({ initialBalance, initialDate })

/**
 * Wallets both sides have, with a different opening balance or date. Neither is right by
 * itself, so the user picks for each one before a merge (FR-9.2).
 */
export function openingConflicts(phone: Wallet[], backup: Wallet[]): OpeningConflict[] {
  const theirs = new Map(backup.map((w) => [w.id, w]))
  return phone.flatMap((mine) => {
    const other = theirs.get(mine.id)
    if (!other || (other.initialBalance === mine.initialBalance && other.initialDate === mine.initialDate)) return []
    return [{ id: mine.id, name: mine.name, person: isPerson(mine), phone: opening(mine), backup: opening(other) }]
  })
}

/** `mine`, and the rows of `theirs` that can be stored next to them. */
function withMissing<T extends object>(table: BackupTable, mine: T[], theirs: T[]): T[] {
  const taken = new Set(mine.flatMap((row) => rowKeys(table, row)))
  return [...mine, ...theirs.filter((row) => !rowKeys(table, row).some((key) => taken.has(key)))]
}

/**
 * The backup's transactions this phone doesn't have. One that came from a schedule is also
 * here already when the phone recorded that date itself, under another id, and is left out when
 * that date was skipped here. An admin fee goes with its transfer: editing a transfer gives its
 * fee a new id, so the fee's own id says nothing.
 */
function missingTransactions(phone: AppData, backup: Transaction[]): Transaction[] {
  const keysOf = ({ id, recurringId, occurrenceDate }: Transaction) => (recurringId && occurrenceDate ? [id, occurrenceKey(recurringId, occurrenceDate)] : [id])
  const skipped = phone.recurringOccurrences.filter((o) => o.status === 'skipped').map((o) => occurrenceKey(o.recurringId, o.date))
  const here = new Set([...phone.transactions.flatMap(keysOf), ...skipped])
  const isHere = (tx: Transaction) => keysOf(tx).some((key) => here.has(key))
  const theirs = new Map(backup.map((tx) => [tx.id, tx]))
  return backup.filter((tx) => {
    if (isHere(tx)) return false
    if (!tx.linkedId) return true
    const transfer = theirs.get(tx.linkedId)
    return transfer ? !isHere(transfer) : !here.has(tx.linkedId)
  })
}

/** This phone's occurrences; one still waiting here takes over what the backup says happened to it. */
function settledOccurrences(phone: RecurringOccurrence[], backup: RecurringOccurrence[]): RecurringOccurrence[] {
  const theirs = new Map(backup.map((o) => [occurrenceKey(o.recurringId, o.date), o]))
  return phone.map((mine) => {
    const other = theirs.get(occurrenceKey(mine.recurringId, mine.date))
    if (mine.status !== 'pending' || !other || other.status === 'pending') return mine
    const { status, transactionId, amountOverride, updatedAt } = other
    return { ...mine, status, transactionId, amountOverride, updatedAt }
  })
}

/** The payday that month periods follow. One that was never saved is the default: calendar months. */
function paydayOf(settings: SettingRow[]): string {
  const valueOf = (key: SettingKey) => settings.find((row) => row.key === key)?.value
  return `${valueOf('monthStartDay') ?? 1} ${valueOf('paydayWeekend') ?? 'none'}`
}

/**
 * This phone's settings, and those it has none of. Period starts that were moved belong to the
 * payday they were set for (`savePayday` clears them), so they don't come along to another one.
 * The answers to "Gaji sudah masuk?" never do: they may be about a start that stays behind.
 * Only a backup file of this phone's own data counts as its last backup (FR-9.4).
 */
function mergedSettings(phone: SettingRow[], backup: SettingRow[]): SettingRow[] {
  const samePayday = paydayOf(withMissing('settings', phone, backup)) === paydayOf(backup)
  const stays = ({ key }: SettingRow) => key === 'lastBackupAt' || key === 'answeredSalaries' || (key === 'periodOverrides' && !samePayday)
  return withMissing('settings', phone, backup.filter((row) => !stays(row)))
}

/**
 * This phone's data with what the backup has on top (FR-9.2). What is here already stays as it
 * is, apart from the opening balances the user chose and bills that were still waiting. Rows
 * that don't change are the same objects, so the caller can tell what to write; merging the
 * same file again gives no new ones.
 *
 * Reminders are left out: the app rebuilds them from the rest.
 */
export function mergeData(phone: AppData, backup: AppData, choices: OpeningChoices): AppData {
  const chosen = new Map(
    openingConflicts(phone.wallets, backup.wallets)
      .filter(({ id }) => choices[id] === 'backup')
      .map((conflict) => [conflict.id, conflict.backup]),
  )
  return {
    wallets: withMissing('wallets', phone.wallets.map((w) => (chosen.has(w.id) ? { ...w, ...chosen.get(w.id) } : w)), backup.wallets),
    categories: withMissing('categories', phone.categories, backup.categories),
    transactions: [...phone.transactions, ...missingTransactions(phone, backup.transactions)],
    budgets: withMissing('budgets', phone.budgets, backup.budgets),
    recurring: withMissing('recurring', phone.recurring, backup.recurring),
    recurringOccurrences: withMissing('recurringOccurrences', settledOccurrences(phone.recurringOccurrences, backup.recurringOccurrences), backup.recurringOccurrences),
    reminders: phone.reminders,
    settings: mergedSettings(phone.settings, backup.settings),
  }
}
