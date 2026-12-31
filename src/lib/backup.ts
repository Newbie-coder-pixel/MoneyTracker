import {
  ADMIN_FEE_CATEGORY_ID,
  TOTAL_BUDGET_ID,
  type Budget,
  type Category,
  type CategoryKind,
  type Frequency,
  type OccurrenceStatus,
  type Recurring,
  type RecurringOccurrence,
  type RecurringTemplate,
  type Reminder,
  type ReminderKind,
  type SettingKey,
  type SettingRow,
  type Transaction,
  type TransactionType,
  type Wallet,
  type WalletType,
  type WeekendRule,
} from '../db/types'
import { t as messages, type Messages } from '../i18n'
import { isDateKey, toDateKey, toTimeKey } from './dates'
import { MAX_AMOUNT } from './money'

export const BACKUP_APP_ID = 'money-tracker'
export const BACKUP_REMINDER_DAYS = 7

/** Every row of every table, as the app stores it. */
export interface AppData {
  wallets: Wallet[]
  categories: Category[]
  transactions: Transaction[]
  budgets: Budget[]
  recurring: Recurring[]
  recurringOccurrences: RecurringOccurrence[]
  reminders: Reminder[]
  settings: SettingRow[]
}
export type BackupTable = keyof AppData

export interface BackupFile {
  app: typeof BACKUP_APP_ID
  schemaVersion: number
  exportedAt: string
  /** An emergency copy ("Simpan apa adanya"): it has a row that `checkBackup` refuses. */
  unchecked?: true
  data: AppData
}

/**
 * With the local date and time, so that two files of one day are told apart (FR-9.1). `earlier` is
 * when files that already left the phone were made: after one of the same minute, the seconds are
 * added. The time has no ":", which the Files app of an iPhone refuses. An emergency copy says so
 * in its name too, so it isn't mistaken for a backup later.
 */
export function backupFileName({ exportedAt, unchecked }: Pick<BackupFile, 'exportedAt' | 'unchecked'>, ...earlier: (number | string | undefined)[]): string {
  const minuteOf = (moment: number | string) => new Date(moment).setSeconds(0, 0)
  const madeAt = new Date(exportedAt)
  const sameMinute = earlier.some((moment) => moment !== undefined && minuteOf(moment) === minuteOf(exportedAt))
  const time = toTimeKey(madeAt).replace(':', '') + (sameMinute ? String(madeAt.getSeconds()).padStart(2, '0') : '')
  return `money-tracker-${unchecked ? messages().backup.asIsFileName : 'backup'}-${toDateKey(madeAt)} ${time}.json`
}

/**
 * What a password manager keeps the password of a backup file under (FR-9.7): the date and time in
 * the name of the file, the same in every language. Undefined for a file with another name.
 */
export function passwordAccount(fileName: string): string | undefined {
  const madeAt = /\d{4}-\d{2}-\d{2} \d{4}(\d{2})?/.exec(fileName)?.[0]
  return madeAt && `Backup ${madeAt}`
}

type Row = Record<string, unknown>
type Check = (value: unknown) => boolean

const isString: Check = (v) => typeof v === 'string'
const isText: Check = (v) => typeof v === 'string' && v.length > 0
const isFlag: Check = (v) => typeof v === 'boolean'
const isNumber: Check = (v) => Number.isFinite(v)
export const isObject = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v)
const matches =
  (pattern: RegExp): Check =>
  (v) =>
    typeof v === 'string' && pattern.test(v)
const isBetween =
  (min: number, max: number): Check =>
  (v) =>
    Number.isInteger(v) && (v as number) >= min && (v as number) <= max
const isRupiah = isBetween(-MAX_AMOUNT, MAX_AMOUNT)
const isPositiveRupiah = isBetween(1, MAX_AMOUNT)
/** One of the values of a type. They are keys here, so that it doesn't compile when one is left out. */
const oneOf =
  <T extends string>(values: Record<T, true>): Check =>
  (v) =>
    typeof v === 'string' && Object.hasOwn(values, v)
/** Fields a calculation can do without are only checked when they are there, so older backups pass. */
const optional =
  (check: Check): Check =>
  (v) =>
    v === undefined || check(v)

const isTimeKey = matches(/^([01]\d|2[0-3]):[0-5]\d$/)
const isPeriodKey = matches(/^\d{4}-(0[1-9]|1[0-2])$/)
const isPeriodStarts: Check = (v) => isObject(v) && Object.entries(v).every(([key, start]) => isPeriodKey(key) && isDateKey(start))

/**
 * Every setting: the check of its value, or 'phone' when it belongs to this phone. Those are
 * never in a backup or snapshot, are ignored when an old backup has them, and stay as they are
 * in every restore. The PIN is one of them. A new setting that isn't here doesn't compile.
 */
const SETTINGS = new Map<string, Check | 'phone'>(
  Object.entries({
    monthStartDay: isBetween(1, 31),
    paydayWeekend: oneOf<WeekendRule>({ before: true, after: true, none: true }),
    periodOverrides: isPeriodStarts,
    paydayPromptDone: isFlag,
    hideBalance: isFlag,
    dailyReminderTime: isTimeKey,
    lastBackupAt: isNumber,
    onboarded: isFlag,
    lastOpenedDate: isDateKey,
    lastWalletId: isString,
    pinHash: 'phone',
    pinSalt: 'phone',
    biometricCredentialId: 'phone',
    pushEnabled: 'phone',
    pushClientId: 'phone',
    pushEndpoint: 'phone',
    unconfirmedBackup: 'phone',
    backupSnoozedUntil: 'phone',
    installHintDismissed: 'phone',
    lastSnapshotId: 'phone',
    pinInOldBackup: 'phone',
  } satisfies Record<SettingKey, Check | 'phone'>),
)

export const isDeviceOnly = (row: SettingRow) => SETTINGS.get(row.key) === 'phone'
export const withoutDeviceSettings = (data: AppData): AppData => ({ ...data, settings: data.settings.filter((row) => !isDeviceOnly(row)) })

type Field = keyof Messages['backup']['fields']

/** What a row has at a path: `template.amount` is the amount in its template. */
const valueAt = (row: Row, path: string) => path.split('.').reduce<unknown>((value, key) => (isObject(value) ? value[key] : undefined), row)

/** What each row needs: where it is, what to call it in a message, and its check. The first broken one is reported. */
const FIELDS: Record<BackupTable, [path: string, name: Field, check: (value: unknown, row: Row) => boolean][]> = {
  wallets: [
    ['id', 'id', isText],
    ['name', 'name', isString],
    ['type', 'type', oneOf<WalletType>({ cash: true, ewallet: true, bank: true, credit: true })],
    ['initialBalance', 'initialBalance', isRupiah],
    ['initialDate', 'initialDate', isDateKey],
    ['creditLimit', 'limit', optional(isRupiah)],
    ['statementDay', 'cardDay', optional(isBetween(1, 31))],
    ['dueDay', 'cardDay', optional(isBetween(1, 31))],
    ['includeInTotal', 'content', optional(isFlag)],
    ['archived', 'content', optional(isFlag)],
    ['order', 'content', optional(isNumber)],
    ['createdAt', 'content', optional(isNumber)],
  ],
  categories: [
    ['id', 'id', isText],
    ['name', 'name', isString],
    ['kind', 'type', oneOf<CategoryKind>({ expense: true, income: true })],
    ['archived', 'content', optional(isFlag)],
    ['order', 'content', optional(isNumber)],
    ['createdAt', 'content', optional(isNumber)],
  ],
  transactions: [
    ['id', 'id', isText],
    ['type', 'type', oneOf<TransactionType>({ expense: true, income: true, transfer: true, adjustment: true, refund: true })],
    // An adjustment is the signed difference between two balances, so no form limits it.
    ['amount', 'amount', (v, { type }) => (type === 'adjustment' ? Number.isSafeInteger(v) : isPositiveRupiah(v))],
    ['walletId', 'wallet', isText],
    ['categoryId', 'categoryOrTarget', optional(isString)],
    ['toWalletId', 'categoryOrTarget', optional(isString)],
    ['date', 'date', isDateKey],
    ['time', 'time', isTimeKey],
    ['note', 'content', optional(isString)],
    ['recurringId', 'schedule', optional(isString)],
    ['occurrenceDate', 'schedule', optional(isDateKey)],
    ['linkedId', 'content', optional(isString)],
    ['createdAt', 'content', optional(isNumber)],
  ],
  budgets: [
    ['id', 'id', isText],
    ['categoryId', 'category', isText],
    ['period', 'period', isPeriodKey],
    ['amount', 'amount', isBetween(0, MAX_AMOUNT)],
    ['autoRepeat', 'content', optional(isFlag)],
  ],
  recurring: [
    ['id', 'id', isText],
    ['template', 'template', isObject],
    ['template.amount', 'amount', isPositiveRupiah],
    ['template.walletId', 'wallet', isText],
    ['template.type', 'type', oneOf<RecurringTemplate['type']>({ expense: true, income: true, transfer: true })],
    ['template.categoryId', 'categoryOrTarget', optional(isString)],
    ['template.toWalletId', 'categoryOrTarget', optional(isString)],
    ['name', 'name', optional(isString)],
    ['startDate', 'startDate', isDateKey],
    ['endDate', 'endDate', optional(isDateKey)],
    ['frequency', 'frequency', oneOf<Frequency>({ daily: true, weekly: true, monthly: true, yearly: true })],
    ['interval', 'interval', optional(isBetween(1, Infinity))],
    ['dayOfWeek', 'scheduleDay', optional(isBetween(1, 7))],
    ['dayOfMonth', 'scheduleDay', optional(isBetween(1, 31))],
    ['monthOfYear', 'scheduleDay', optional(isBetween(1, 12))],
    ['maxCount', 'count', optional(isNumber)],
    ['mode', 'mode', optional(oneOf<Recurring['mode']>({ auto: true, confirm: true }))],
    ['paused', 'content', optional(isFlag)],
    ['lastProcessedDate', 'date', optional(isDateKey)],
  ],
  recurringOccurrences: [
    ['id', 'id', isText],
    ['recurringId', 'schedule', isText],
    ['date', 'date', isDateKey],
    ['status', 'status', oneOf<OccurrenceStatus>({ pending: true, done: true, skipped: true })],
    ['amountOverride', 'amount', optional(isPositiveRupiah)],
  ],
  reminders: [
    ['id', 'id', isText],
    ['kind', 'type', optional(oneOf<ReminderKind>({ daily: true, bill: true, credit: true, budget: true, backup: true }))],
    ['status', 'status', optional(oneOf<Reminder['status']>({ active: true, done: true, dismissed: true }))],
    ['dueAt', 'content', optional(isNumber)],
  ],
  settings: [
    ['key', 'key', isText],
    [
      'value',
      'value',
      (v, { key }) => {
        // A setting this version doesn't know is kept, not refused.
        const check = SETTINGS.get(key as string)
        return typeof check !== 'function' || check(v)
      },
    ],
  ],
}

/** Every table, in the order they are checked and written. */
export const BACKUP_TABLES = Object.keys(FIELDS) as BackupTable[]

/** What the database keeps unique: the id (or a setting's key), and in two tables a pair of fields as well. */
export function rowKeys(table: BackupTable, row: object): string[] {
  const { id, key, period, categoryId, recurringId, date } = row as Row
  if (table === 'settings') return [`${key}`]
  if (table === 'budgets') return [`${id}`, `${period}|${categoryId}`]
  if (table === 'recurringOccurrences') return [`${id}`, `${recurringId}|${date}`]
  return [`${id}`]
}

export interface BrokenRow {
  table: BackupTable
  /** Its place in the table, from 0. */
  index: number
  field: Field
  row: unknown
}

/** The first row that would break the app or can't be stored, or null. */
function findBrokenRow(data: Record<BackupTable, unknown[]>): BrokenRow | null {
  for (const table of BACKUP_TABLES) {
    const seen = new Set<string>()
    for (const [index, row] of data[table].entries()) {
      if (!isObject(row)) return { table, index, field: 'content', row }
      const broken = FIELDS[table].find(([path, , check]) => !check(valueAt(row, path), row))
      if (broken) return { table, index, field: broken[1], row }
      const keys = rowKeys(table, row)
      if (keys.some((key) => seen.has(key))) return { table, index, field: 'duplicate', row }
      keys.forEach((key) => seen.add(key))
    }
  }

  const ids = (table: BackupTable) => new Set(data[table].map((row) => (row as Row).id))
  const wallets = ids('wallets')
  // Older versions could delete "Biaya Admin" while nothing used it, but transfer fees still went there; a restore puts it back.
  const categories = ids('categories').add(ADMIN_FEE_CATEGORY_ID)
  const missing = ({ type, walletId, toWalletId, categoryId }: Row): Field | null => {
    if (!wallets.has(walletId)) return 'missingWallet'
    if (type === 'transfer') return wallets.has(toWalletId) ? null : 'missingToWallet'
    return type === 'adjustment' || categoryId === undefined || categories.has(categoryId) ? null : 'missingCategory'
  }
  const references: Partial<Record<BackupTable, (row: Row) => Field | null>> = {
    transactions: missing,
    recurring: (row) => missing(row.template as Row),
    budgets: ({ categoryId }) => (categoryId === TOTAL_BUDGET_ID || categories.has(categoryId) ? null : 'missingCategory'),
  }
  for (const table of BACKUP_TABLES) {
    for (const [index, row] of data[table].entries()) {
      const field = references[table]?.(row as Row)
      if (field) return { table, index, field, row }
    }
  }
  return null
}

export type BackupCheck = { ok: true; file: BackupFile } | { ok: false; error: string; broken?: BrokenRow }

/**
 * Validates a parsed backup (FR-9.2), down to the fields each row needs and the rows it points
 * at, so a damaged file is refused before anything on the device is touched. An export goes
 * through the same check (FR-9.1): whatever the app itself can store has to pass, such as the
 * transactions of a deleted schedule, an opening date in the future and a schedule on an
 * archived wallet.
 */
export function checkBackup(json: unknown, currentSchemaVersion: number): BackupCheck {
  const m = messages().backup
  if (!isObject(json) || json.app !== BACKUP_APP_ID || typeof json.schemaVersion !== 'number' || !isObject(json.data)) return { ok: false, error: m.notBackup }
  if (json.schemaVersion > currentSchemaVersion) return { ok: false, error: m.newerVersion }
  const data = json.data
  const missing = BACKUP_TABLES.find((table) => !Array.isArray(data[table]))
  if (missing) return { ok: false, error: m.missingTable(missing) }
  const broken = findBrokenRow(data as Record<BackupTable, unknown[]>)
  if (broken) return { ok: false, error: m.brokenRow(m.tables[broken.table], broken.index + 1, m.fields[broken.field]), broken }
  return { ok: true, file: json as unknown as BackupFile }
}

/**
 * The `lastBackupAt` that a file stands for (FR-9.4), or undefined: an emergency copy doesn't
 * count, and a date that can't be read says nothing. Never later than now, because a phone whose
 * clock was ahead would keep the reminder away until that day.
 */
export function backupMadeAt({ exportedAt = '', unchecked }: Partial<Pick<BackupFile, 'exportedAt' | 'unchecked'>>, now = Date.now()): number | undefined {
  const madeAt = Date.parse(exportedAt)
  return unchecked || Number.isNaN(madeAt) ? undefined : Math.min(madeAt, now)
}

/** The data without what the app keeps up by itself: reminders, how far the schedules are, and the last backup. */
const ownData = (data: AppData): AppData => ({
  ...data,
  reminders: [],
  recurring: data.recurring.map((r) => ({ ...r, lastProcessedDate: undefined })),
  settings: data.settings.filter((row) => row.key !== 'lastBackupAt'),
})

/** Whether the data has changed since this backup was made. */
export const isOutdated = (backup: BackupFile, data: AppData): boolean => JSON.stringify(ownData(backup.data)) !== JSON.stringify(ownData(data))

/** Days since the last backup (or since install when never backed up); null if unknown. */
export function backupAgeDays(lastBackupAt: number | undefined, installedAt: number | undefined, now: number): number | null {
  const since = lastBackupAt ?? installedAt
  if (since === undefined) return null
  return Math.floor((now - since) / 86_400_000)
}
