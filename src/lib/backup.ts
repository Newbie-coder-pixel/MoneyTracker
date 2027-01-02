import {
  ADMIN_FEE_CATEGORY_ID,
  NAME_LIMIT,
  TEXT_LIMIT,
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
import { fileStamp, isDateKey } from './dates'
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
 * added. An emergency copy says so in its name too, so it isn't mistaken for a backup later.
 */
export function backupFileName({ exportedAt, unchecked }: Pick<BackupFile, 'exportedAt' | 'unchecked'>, ...earlier: (number | string | undefined)[]): string {
  const minuteOf = (moment: number | string) => new Date(moment).setSeconds(0, 0)
  const madeAt = new Date(exportedAt)
  const sameMinute = earlier.some((moment) => moment !== undefined && minuteOf(moment) === minuteOf(exportedAt))
  const seconds = sameMinute ? String(madeAt.getSeconds()).padStart(2, '0') : ''
  return `money-tracker-${unchecked ? messages().backup.asIsFileName : 'backup'}-${fileStamp(madeAt)}${seconds}.json`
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

const isUpTo =
  (limit: number): Check =>
  (v) =>
    typeof v === 'string' && v.length <= limit
/** A name, or the id of something else; it may be empty. */
const isName = isUpTo(NAME_LIMIT)
const isNote = isUpTo(TEXT_LIMIT)
const isText: Check = (v) => isName(v) && v !== ''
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
/** Not a name that every object has, such as "constructor": looked up by it, something is found that isn't data. */
const isKey: Check = (v) => isName(v) && !((v as string) in Object.prototype)
const isId: Check = (v) => isText(v) && isKey(v)
const isColor = matches(/^#[0-9a-f]{6}$/i)
/** A screen of the app itself. Browsers read a backslash as "/" and skip tabs and line breaks, so none of those. */
export const isAppPath = matches(/^\/(?!\/)[^\s\\]{0,2000}$/)
/** A moment that a date can have, in epoch ms. A later one can't be written as text. */
const isMoment: Check = (v) => Number.isFinite(v) && Math.abs(v as number) <= 8.64e15
/** One of the values of a type. They are keys here, so that it doesn't compile when one is left out. */
const oneOf =
  <T extends string>(values: Record<T, true>): Check =>
  (v) =>
    typeof v === 'string' && Object.hasOwn(values, v)
const isTimeKey = matches(/^([01]\d|2[0-3]):[0-5]\d$/)
const isPeriodKey = matches(/^\d{4}-(0[1-9]|1[0-2])$/)
const isIdList: Check = (v) => Array.isArray(v) && v.every(isName)
const isPeriodStarts: Check = (v) => isObject(v) && Object.entries(v).every(([key, start]) => isPeriodKey(key) && isDateKey(start))

/**
 * Every setting: the check of its value, or 'phone' when it belongs to this phone. Those are
 * never in a backup or snapshot, are ignored when an old backup has them, and stay as they are
 * in every restore. The PIN is one of them. A new setting that isn't here doesn't compile, and
 * one that a file has besides these is left out.
 */
const SETTINGS = new Map<string, Check | 'phone'>(
  Object.entries({
    monthStartDay: isBetween(1, 31),
    paydayWeekend: oneOf<WeekendRule>({ before: true, after: true, none: true }),
    periodOverrides: isPeriodStarts,
    answeredSalaries: isIdList,
    paydayPromptDone: isFlag,
    hideBalance: isFlag,
    amountToKeep: isBetween(0, MAX_AMOUNT),
    dailyReminderTime: isTimeKey,
    lastBackupAt: isMoment,
    onboarded: isFlag,
    lastOpenedDate: isDateKey,
    lastWalletId: isName,
    pinHash: 'phone',
    pinSalt: 'phone',
    pinTries: 'phone',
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

/** One field: what to call it in a message, its check, and what becomes of a row that lacks it. */
interface Rule {
  name: Field
  check: (value: unknown, row: Row) => boolean
  /** 'refuse' the file, 'leave' the row without it, or fill it in: with this value, or with the place of the row. */
  missing: 'refuse' | 'leave' | { value: unknown } | 'place'
}
/** The fields of an object inside a row. */
interface Part<T> {
  name: Field
  fields: Rules<T>
}
/** A rule for every field of a type: one that is left out here, or is no field of it, doesn't compile. Only what the type calls optional may be left out of a row. */
type Rules<T> = { [K in keyof T]-?: undefined extends T[K] ? Rule & { missing: 'leave' } : T[K] extends RecurringTemplate ? Part<T[K]> : Rule & { missing: Exclude<Rule['missing'], 'leave'> } }
/** The same without the types, to go through them. */
type AnyRules = Record<string, Rule | Part<Row>>

const required = (name: Field, check: Rule['check']) => ({ name, check, missing: 'refuse' }) as const
const optional = (name: Field, check: Check) => ({ name, check, missing: 'leave' }) as const
const filled = (name: Field, check: Check, value: unknown) => ({ name, check, missing: { value } }) as const
const PLAIN_COLOR = '#78716c'
const createdAt = filled('content', isMoment, 0)
const order = { name: 'content', check: isNumber, missing: 'place' } as const

/**
 * What a row of each table has, in the order in which it is checked; the first field that is wrong
 * gets reported. Fields that came with a later version, or that a calculation can do without, are
 * filled in the way a new row has them, so that older backups pass.
 */
const RULES: { [T in BackupTable]: T extends 'settings' ? Record<keyof SettingRow, Rule> : Rules<AppData[T][number]> } = {
  wallets: {
    id: required('id', isId),
    name: required('name', isName),
    type: required('type', oneOf<WalletType>({ cash: true, ewallet: true, bank: true, credit: true, person: true })),
    initialBalance: required('initialBalance', isRupiah),
    initialDate: required('initialDate', isDateKey),
    creditLimit: optional('limit', isRupiah),
    statementDay: optional('cardDay', isBetween(1, 31)),
    dueDay: optional('cardDay', isBetween(1, 31)),
    payLater: optional('content', isFlag),
    color: filled('color', isColor, PLAIN_COLOR),
    icon: filled('icon', isKey, 'wallet'),
    includeInTotal: filled('content', isFlag, true),
    archived: filled('content', isFlag, false),
    order,
    createdAt,
  },
  categories: {
    id: required('id', isId),
    name: required('name', isName),
    kind: required('type', oneOf<CategoryKind>({ expense: true, income: true })),
    icon: filled('icon', isKey, 'ellipsis'),
    color: filled('color', isColor, PLAIN_COLOR),
    isDefault: filled('content', isFlag, false),
    systemKey: optional('content', oneOf<NonNullable<Category['systemKey']>>({ 'other-expense': true, 'other-income': true, 'admin-fee': true })),
    archived: filled('content', isFlag, false),
    order,
    createdAt,
  },
  transactions: {
    id: required('id', isId),
    type: required('type', oneOf<TransactionType>({ expense: true, income: true, transfer: true, adjustment: true, refund: true })),
    // An adjustment is the signed difference between two balances, so no form limits it.
    amount: required('amount', (v, row) => (row.type === 'adjustment' ? Number.isSafeInteger(v) : isPositiveRupiah(v))),
    walletId: required('wallet', isText),
    categoryId: optional('categoryOrTarget', isName),
    toWalletId: optional('categoryOrTarget', isName),
    date: required('date', isDateKey),
    time: required('time', isTimeKey),
    note: filled('content', isNote, ''),
    recurringId: optional('schedule', isName),
    occurrenceDate: optional('schedule', isDateKey),
    linkedId: optional('content', isName),
    createdAt,
    updatedAt: createdAt,
  },
  budgets: {
    id: required('id', isId),
    categoryId: required('category', isText),
    period: required('period', isPeriodKey),
    amount: required('amount', isBetween(0, MAX_AMOUNT)),
    autoRepeat: filled('content', isFlag, true),
    alerted80: filled('content', isFlag, false),
    alerted100: filled('content', isFlag, false),
  },
  recurring: {
    id: required('id', isId),
    template: {
      name: 'template',
      fields: {
        amount: required('amount', isPositiveRupiah),
        walletId: required('wallet', isText),
        type: required('type', oneOf<RecurringTemplate['type']>({ expense: true, income: true, transfer: true })),
        categoryId: optional('categoryOrTarget', isName),
        toWalletId: optional('categoryOrTarget', isName),
        note: filled('content', isNote, ''),
      },
    },
    name: filled('name', isName, ''),
    startDate: required('startDate', isDateKey),
    endDate: optional('endDate', isDateKey),
    frequency: required('frequency', oneOf<Frequency>({ daily: true, weekly: true, monthly: true, yearly: true })),
    interval: filled('interval', isBetween(1, Infinity), 1),
    dayOfWeek: optional('scheduleDay', isBetween(1, 7)),
    dayOfMonth: optional('scheduleDay', isBetween(1, 31)),
    monthOfYear: optional('scheduleDay', isBetween(1, 12)),
    maxCount: optional('count', isNumber),
    mode: filled('mode', oneOf<Recurring['mode']>({ auto: true, confirm: true }), 'confirm'),
    paused: filled('content', isFlag, false),
    lastProcessedDate: optional('date', isDateKey),
    createdAt,
  },
  recurringOccurrences: {
    id: required('id', isId),
    recurringId: required('schedule', isText),
    date: required('date', isDateKey),
    status: required('status', oneOf<OccurrenceStatus>({ pending: true, done: true, skipped: true })),
    transactionId: optional('content', isName),
    amountOverride: optional('amount', isPositiveRupiah),
    createdAt,
    updatedAt: createdAt,
  },
  reminders: {
    id: required('id', isId),
    kind: filled('type', oneOf<ReminderKind>({ daily: true, bill: true, credit: true, budget: true, backup: true }), 'daily'),
    refId: filled('content', isNote, ''),
    title: filled('content', isNote, ''),
    body: filled('content', isNote, ''),
    dueAt: filled('content', isMoment, 0),
    status: filled('status', oneOf<Reminder['status']>({ active: true, done: true, dismissed: true }), 'dismissed'),
    link: optional('content', isAppPath),
    createdAt,
  },
  settings: {
    key: required('key', isText),
    value: required('value', (v, row) => {
      const check = SETTINGS.get(row.key as string)
      return typeof check !== 'function' || check(v)
    }),
  },
}

/** Every table, in the order they are checked and written. */
export const BACKUP_TABLES = Object.keys(RULES) as BackupTable[]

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

/** The first field that is wrong in a row, or in a part of it, or null. */
function brokenField(rules: AnyRules, row: Row): Field | null {
  for (const [key, rule] of Object.entries(rules)) {
    const value = Object.hasOwn(row, key) ? row[key] : undefined
    if ('fields' in rule) {
      const broken = isObject(value) ? brokenField(rule.fields, value) : rule.name
      if (broken) return broken
    } else if ((value !== undefined || rule.missing === 'refuse') && !rule.check(value, row)) return rule.name
  }
  return null
}

/**
 * A row with the fields that its table has and nothing else, and what it lacks filled in. The
 * fields stay in the order they were in, so that a row with nothing to change stays the same text.
 */
function tidyRow(rules: AnyRules, row: Row, place: number): Row {
  const tidy = Object.fromEntries(Object.entries(row).filter(([key, value]) => Object.hasOwn(rules, key) && value !== undefined))
  for (const [key, rule] of Object.entries(rules)) {
    const value = tidy[key]
    if ('fields' in rule) {
      if (isObject(value)) tidy[key] = tidyRow(rule.fields, value, place)
    } else if (value === undefined) {
      if (rule.missing === 'place') tidy[key] = place
      else if (typeof rule.missing === 'object') tidy[key] = rule.missing.value
    }
  }
  return tidy
}

/** The data with only the fields and settings that this version has, also when there is something wrong with it. */
function tidyData(data: AppData): AppData {
  const isKnown = (table: BackupTable, row: unknown) => table !== 'settings' || !isObject(row) || SETTINGS.has(row.key as string)
  const tidy = (table: BackupTable) =>
    (data[table] as unknown[]).filter((row) => isKnown(table, row)).map((row, place) => (isObject(row) ? tidyRow(RULES[table] as AnyRules, row, place) : row))
  return Object.fromEntries(BACKUP_TABLES.map((table) => [table, tidy(table)])) as unknown as AppData
}

/** The first row that would break the app or can't be stored, or null. */
function findBrokenRow(data: Record<BackupTable, unknown[]>): BrokenRow | null {
  for (const table of BACKUP_TABLES) {
    const seen = new Set<string>()
    for (const [index, row] of data[table].entries()) {
      const field = isObject(row) ? brokenField(RULES[table] as AnyRules, row) : 'content'
      if (field || !isObject(row)) return { table, index, field: field ?? 'content', row }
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
 * Validates a parsed backup (FR-9.2), down to every field of each row and the rows it points
 * at, so a damaged or harmful file is refused before anything on the device is touched. What
 * comes out has only what the app knows, with missing fields filled in. An export goes through
 * the same check (FR-9.1): whatever the app itself can store has to pass, such as the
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
  return {
    ok: true,
    file: {
      app: BACKUP_APP_ID,
      schemaVersion: json.schemaVersion,
      exportedAt: typeof json.exportedAt === 'string' ? json.exportedAt : '',
      ...(json.unchecked ? { unchecked: true } : {}),
      data: tidyData(data as unknown as AppData),
    },
  }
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

/** The data as a backup has it, without what the app keeps up by itself: reminders, how far the schedules are, and the last backup. */
function ownData(data: AppData): AppData {
  const tidy = tidyData(data)
  return {
    ...tidy,
    reminders: [],
    recurring: tidy.recurring.map((r) => ({ ...r, lastProcessedDate: undefined })),
    settings: tidy.settings.filter((row) => row.key !== 'lastBackupAt'),
  }
}

/** Whether the data has changed since this backup was made. */
export const isOutdated = (backup: BackupFile, data: AppData): boolean => JSON.stringify(ownData(backup.data)) !== JSON.stringify(ownData(data))

/**
 * Days since the last backup, or since the first wallet (about when the app was installed) when
 * there is none; null if unknown. A moment that is still to come doesn't count: one from a file, or
 * from a phone whose date was wrong, would keep the reminder away until then.
 */
export function backupAgeDays(lastBackupAt: number | undefined, wallets: Pick<Wallet, 'createdAt'>[], now: number): number | null {
  const first = wallets.reduce((oldest, { createdAt }) => (createdAt < oldest ? createdAt : oldest), Infinity)
  const since = [lastBackupAt, first].find((moment) => moment !== undefined && moment <= now)
  return since === undefined ? null : Math.floor((now - since) / 86_400_000)
}
