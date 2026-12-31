import Dexie, { type EntityTable } from 'dexie'
import {
  NAME_LIMIT,
  TEXT_LIMIT,
  type Budget,
  type Category,
  type Recurring,
  type RecurringOccurrence,
  type Reminder,
  type SettingRow,
  type Transaction,
  type Wallet,
} from './types'

/** Bump together with a new `db.version(n)` block; stored in backups (FR-9.1). */
export const SCHEMA_VERSION = 1

const LIMITS = Object.entries({ name: NAME_LIMIT, note: TEXT_LIMIT, title: TEXT_LIMIT, body: TEXT_LIMIT })

/** What every read gives of a row: a text over its limit is cut short. Older versions restored one from a crafted file. */
function withShortTexts(row: Record<string, unknown> | undefined): typeof row {
  if (!row) return row
  const changes: typeof row = {}
  for (const [key, limit] of LIMITS) {
    const text = row[key]
    if (typeof text === 'string' && text.length > limit) changes[key] = `${text.slice(0, limit - 1)}…`
  }
  // A schedule has the note of its transactions in here.
  const template = withShortTexts(row.template as typeof row)
  if (template !== row.template) changes.template = template
  return Object.keys(changes).length ? { ...row, ...changes } : row
}

export class MoneyTrackerDB extends Dexie {
  wallets!: EntityTable<Wallet, 'id'>
  categories!: EntityTable<Category, 'id'>
  transactions!: EntityTable<Transaction, 'id'>
  budgets!: EntityTable<Budget, 'id'>
  recurring!: EntityTable<Recurring, 'id'>
  recurringOccurrences!: EntityTable<RecurringOccurrence, 'id'>
  reminders!: EntityTable<Reminder, 'id'>
  settings!: EntityTable<SettingRow, 'key'>

  constructor(name = 'money-tracker') {
    super(name)
    // Booleans (archived, paused) aren't valid IndexedDB keys, so they're filtered in memory.
    // `&` marks a unique index: [recurringId+date] is the recurring dedup guard (PRD §6.2, §8.4).
    this.version(1).stores({
      wallets: 'id',
      categories: 'id, kind',
      transactions: 'id, date, [type+date], categoryId, walletId, toWalletId, recurringId, linkedId, createdAt',
      budgets: 'id, period, &[period+categoryId]',
      recurring: 'id',
      recurringOccurrences: 'id, recurringId, status, &[recurringId+date]',
      reminders: 'id, status, dueAt, [kind+refId]',
      settings: 'key',
    })
    // Migrations: add `this.version(2).stores({...}).upgrade(tx => ...)` below and bump
    // SCHEMA_VERSION. Take a pre-migration backup first for structural changes (FR-10.6).

    for (const table of this.tables) table.hook('reading', withShortTexts)
  }
}

export const db = new MoneyTrackerDB()

export const ALL_TABLES = [
  'wallets',
  'categories',
  'transactions',
  'budgets',
  'recurring',
  'recurringOccurrences',
  'reminders',
  'settings',
] as const

export type TableName = (typeof ALL_TABLES)[number]
