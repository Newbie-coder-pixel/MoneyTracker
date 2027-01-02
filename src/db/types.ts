/** Local calendar date, `YYYY-MM-DD`. Never a UTC timestamp (PRD §8.4). */
export type DateKey = string
/** Local time, `HH:mm`. */
export type TimeKey = string

/**
 * How long a name or an id can be, and a note or the text of a reminder. That is far more than any
 * form takes or the app writes, so a longer one is from a crafted file (FR-9.2). The check of a
 * backup refuses it, and `schema.ts` reads only a part of it: with some hundred thousand characters
 * on the screen, an iPhone's browser is busy for more than a minute.
 */
export const NAME_LIMIT = 200
export const TEXT_LIMIT = 2_000

/** Where the payday goes when it falls on a Saturday or Sunday. */
export type WeekendRule = 'before' | 'after' | 'none'

/** A `person` borrows from the user or lends to them (FR-11.1): above 0 they owe the user, below 0 the user owes them. */
export type WalletType = 'cash' | 'ewallet' | 'bank' | 'credit' | 'person'

export interface Wallet {
  id: string
  name: string
  type: WalletType
  color: string
  icon: string
  /** Integer Rupiah. For credit cards a debt is negative. */
  initialBalance: number
  initialDate: DateKey
  /** Always false for a person. What counts goes by `isInTotal`, which also looks at the type. */
  includeInTotal: boolean
  /** Credit cards only (FR-3.7). */
  creditLimit?: number
  statementDay?: number
  dueDay?: number
  /** People only: "Bayar nanti". What the user owes them isn't taken off "Aman dibelanjakan", only what is planned to be paid back (FR-11.6). */
  payLater?: boolean
  archived: boolean
  order: number
  createdAt: number
}

export type CategoryKind = 'expense' | 'income'

/** The built-in "Biaya Admin" category, where the fee of a transfer goes (FR-1.5). */
export const ADMIN_FEE_CATEGORY_ID = 'cat-admin-fee'

export interface Category {
  id: string
  name: string
  kind: CategoryKind
  icon: string
  color: string
  isDefault: boolean
  /** Built-in categories with special rules ("Lainnya", "Biaya Admin"). */
  systemKey?: 'other-expense' | 'other-income' | 'admin-fee'
  archived: boolean
  order: number
  createdAt: number
}

export type TransactionType = 'expense' | 'income' | 'transfer' | 'adjustment' | 'refund'

export interface Transaction {
  id: string
  type: TransactionType
  /**
   * Integer Rupiah, always > 0 — except `adjustment`, which is the signed
   * difference applied to the wallet (FR-3.4).
   */
  amount: number
  /** Required for expense/income; for refund it is the original expense category (FR-1.9). */
  categoryId?: string
  /** Source wallet; for income/refund/adjustment the wallet that receives the change. */
  walletId: string
  /** Transfer destination. */
  toWalletId?: string
  date: DateKey
  time: TimeKey
  note: string
  recurringId?: string
  /** Back-link to the schedule occurrence; not unique (dedup lives in recurringOccurrences). */
  occurrenceDate?: DateKey
  /** Admin-fee expense created alongside a transfer points to the transfer (FR-1.5). */
  linkedId?: string
  createdAt: number
  updatedAt: number
}

/** Budget row for the whole month instead of one category. */
export const TOTAL_BUDGET_ID = '__total__'

export interface Budget {
  id: string
  /** Category id, or TOTAL_BUDGET_ID. (Not null: null can't be part of an IndexedDB compound key.) */
  categoryId: string
  /** `YYYY-MM`, named after the month the period starts in (PRD §6.2). */
  period: string
  amount: number
  autoRepeat: boolean
  alerted80: boolean
  alerted100: boolean
}

export type Frequency = 'daily' | 'weekly' | 'monthly' | 'yearly'

export interface RecurringTemplate {
  type: 'expense' | 'income' | 'transfer'
  amount: number
  categoryId?: string
  walletId: string
  toWalletId?: string
  note: string
}

export interface Recurring {
  id: string
  /** Display name, e.g. "Kos". */
  name: string
  template: RecurringTemplate
  frequency: Frequency
  /** Every N days/weeks/months/years. */
  interval: number
  /** Weekly: ISO weekday 1 (Mon) – 7 (Sun). */
  dayOfWeek?: number
  /** Monthly/yearly: 1–31; clamps to the month's last day. */
  dayOfMonth?: number
  /** Yearly: 1–12. */
  monthOfYear?: number
  startDate: DateKey
  endDate?: DateKey
  maxCount?: number
  mode: 'auto' | 'confirm'
  paused: boolean
  /** Last date the catch-up has handled (inclusive). */
  lastProcessedDate?: DateKey
  createdAt: number
}

export type OccurrenceStatus = 'pending' | 'done' | 'skipped'

export interface RecurringOccurrence {
  id: string
  recurringId: string
  date: DateKey
  status: OccurrenceStatus
  transactionId?: string
  amountOverride?: number
  createdAt: number
  updatedAt: number
}

export type ReminderKind = 'daily' | 'bill' | 'credit' | 'budget' | 'backup'

export interface Reminder {
  id: string
  kind: ReminderKind
  /** Budget/recurring/wallet id the reminder is about; with kind it makes the reminder idempotent. */
  refId: string
  title: string
  body: string
  /** Epoch ms when it becomes visible. */
  dueAt: number
  status: 'active' | 'done' | 'dismissed'
  /** In-app route to open, e.g. `/lainnya/budget`. */
  link?: string
  createdAt: number
}

/** Wrong PINs in a row, and what was left of the delay after the last one at a moment (epoch ms). */
export interface PinTries {
  wrong: number
  left: number
  at: number
}

export interface Settings {
  /** Payday, 1–31 (29–31 clamp to the month's end; 31 = "akhir bulan"). Month periods start here. */
  monthStartDay: number
  /** Where a weekend payday goes; 'none' keeps the date (the default, a plain start day). */
  paydayWeekend: WeekendRule
  /** One-off period starts (salary early before a holiday), keyed by period key `YYYY-MM`. */
  periodOverrides?: Record<string, DateKey>
  /** The incomes in "Gaji" for which "Gaji sudah masuk?" was answered, the last ones only (FR-4.5). */
  answeredSalaries?: string[]
  /** The payday has been chosen (onboarding or settings) or the Beranda prompt was dismissed. */
  paydayPromptDone?: boolean
  hideBalance: boolean
  /** "Sisihkan": what is not to be spent, so it isn't in "Aman dibelanjakan" (FR-4.5). */
  amountToKeep: number
  dailyReminderTime: TimeKey
  pinHash?: string
  pinSalt?: string
  /** Gone after the right PIN or Face ID (FR-10.2). */
  pinTries?: PinTries
  /** WebAuthn credential id (base64url) for Face ID / fingerprint unlock; only used while a PIN is set. */
  biometricCredentialId?: string
  lastBackupAt?: number
  /** The `exportedAt` of the last downloaded backup, as long as nobody said it is saved. It outlives a restart (FR-9.4). */
  unconfirmedBackup?: string
  /** Backup banner hidden until this epoch ms ("Nanti saja"). */
  backupSnoozedUntil?: number
  onboarded: boolean
  pushEnabled: boolean
  /** The registration on the server. Stays when push is turned off, so that the server recognises this phone again (FR-8.11). */
  pushClientId?: string
  /** Endpoint registered on the server, to notice when the browser's subscription changes (FR-8.11). */
  pushEndpoint?: string
  /** Last date the app ran recurring catch-up, for diagnostics. */
  lastOpenedDate?: DateKey
  /** Last used wallet, the default in the add form (FR-1.4). */
  lastWalletId?: string
  /** Set after the user has seen the "install to home screen" hint. */
  installHintDismissed?: boolean
  /** The snapshot saved for the last restore or delete-all that went through (db/snapshots.ts). */
  lastSnapshotId?: number
  /** A file of an older version was restored, and it still has a PIN in it. Beranda says so until that is closed (FR-9.2). */
  pinInOldBackup?: boolean
}

export type SettingKey = keyof Settings

export interface SettingRow<K extends SettingKey = SettingKey> {
  key: K
  value: Settings[K]
}
