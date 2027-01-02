import { BACKUP_TABLES, isDeviceOnly, withoutDeviceSettings, type AppData, type BackupFile } from '../lib/backup'
import { computeBalances } from '../lib/balance'
import { budgetsForNewPeriod } from '../lib/budget'
import { todayKey } from '../lib/dates'
import { mergeData, openingConflicts, type Opening, type OpeningChoice, type OpeningChoices, type OpeningConflict } from '../lib/merge'
import { isPerson } from '../lib/people'
import { monthPeriodOf, periodConfig } from '../lib/period'
import { catchUp, tooManyMissed, type TooManyMissed } from '../lib/recurring'
import { totalsOf, type Totals } from '../lib/totals'
import { markBackedUp } from './backup'
import { newId } from './ids'
import { db } from './schema'
import { defaultCategories, ensureSeeded } from './seed'
import { setSetting, settingsFromRows } from './settings'
import { changeWithSnapshot, DataChangedError, deleteSnapshots, oneAtATime, type SnapshotReason } from './snapshots'
import { ADMIN_FEE_CATEGORY_ID, type DateKey, type SettingKey } from './types'

/** A backup file that replaces what is here or is merged with it, or an earlier version of this phone. */
export type RestoreMode = Exclude<SnapshotReason, 'delete'>

/** What gets restored: a checked backup file, or an earlier version with its number. */
export interface RestoreSource extends Partial<Pick<BackupFile, 'exportedAt' | 'unchecked'>> {
  data: AppData
  snapshotId?: number
}

export interface WalletChange {
  id: string
  name: string
  person: boolean
  archived: boolean
  /** Missing when this phone doesn't have the wallet. */
  now?: number
  /** Missing when the restore takes the wallet away. */
  after?: number
}

/** A wallet with two opening balances, and the balance it ends up with under each. */
export type OpeningQuestion = OpeningConflict & { result: Record<OpeningChoice, number> }

/** What a restore comes to. It says what it was made for, so it can be told from an older one. */
export interface RestorePreview {
  mode: RestoreMode
  choices: OpeningChoices
  today: DateKey
  now: Totals
  questions: OpeningQuestion[]
  /** Missing until every question has an answer: there is no default. */
  after?: {
    totals: Totals
    wallets: WalletChange[]
    /** Transactions the schedules missed since the backup; they are recorded with the restore. */
    caughtUp: number
    /** Or the schedules missed so much that nothing of it is recorded, neither now nor by the daily run. */
    tooManyMissed: TooManyMissed | null
    /** The merge has nothing to add or change. */
    nothingNew: boolean
  }
}

/** Older versions could delete "Biaya Admin" while nothing used it, but the next transfer fee was still filed there. Such a backup gets it back. */
function withFeeCategory(data: AppData): AppData {
  const isFee = (row: { categoryId?: string }) => row.categoryId === ADMIN_FEE_CATEGORY_ID
  const usesFee = data.transactions.some(isFee) || data.budgets.some(isFee) || data.recurring.some((r) => isFee(r.template))
  if (!usesFee || data.categories.some((c) => c.id === ADMIN_FEE_CATEGORY_ID)) return data
  return { ...data, categories: [...data.categories, ...defaultCategories().filter((c) => c.id === ADMIN_FEE_CATEGORY_ID)] }
}

/** Data to restore, and what became of the dates its schedules missed. */
interface UpToDate {
  data: AppData
  caughtUp: number
  tooMany: TooManyMissed | null
}

/**
 * What the app does by itself once it opens this data, done already so that the preview has it
 * and it is saved with the rest: the dates the schedules missed (FR-7.4), and the budgets of the
 * periods that began since.
 */
function bringUpToDate(data: AppData, today: DateKey): UpToDate {
  const tooMany = tooManyMissed(data.recurring, today)
  const missed = catchUp({ ...data, recurring: tooMany ? [] : data.recurring }, today, newId)
  const processed = new Map(missed.schedules.map((r) => [r.id, r]))
  const rule = periodConfig(settingsFromRows(data.settings))
  const current = monthPeriodOf(today, rule).key
  let budgets = data.budgets
  for (const period of new Set([...missed.transactions.map((tx) => monthPeriodOf(tx.date, rule).key), current])) {
    budgets = [...budgets, ...budgetsForNewPeriod(budgets, period, current, newId)]
  }
  return {
    data: {
      ...data,
      transactions: [...data.transactions, ...missed.transactions],
      budgets,
      recurring: data.recurring.map((r) => processed.get(r.id) ?? r),
      recurringOccurrences: [...data.recurringOccurrences, ...missed.occurrences],
    },
    caughtUp: missed.transactions.length,
    tooMany,
  }
}

/** Rows that are new, or not the same object any more. */
function changedRows(before: unknown[], after: unknown[]): unknown[] {
  const same = new Set(before)
  return after.filter((row) => !same.has(row))
}

/**
 * The one calculation behind both the preview and the save (FR-9.2): what this phone's data
 * becomes, and the `data` to store for it. An earlier version is stored exactly as it was, also
 * with a row that `checkBackup` refuses; the daily tasks run on it afterwards, as on any other day.
 */
export function planRestore(phone: AppData, backup: AppData, mode: RestoreMode, choices: OpeningChoices, today: DateKey): { preview: RestorePreview; data: AppData } {
  // Older backups still have the PIN and other settings of the phone they were made on.
  const incoming = withoutDeviceSettings(backup)
  const outcome = (): UpToDate => {
    if (mode !== 'version') return bringUpToDate(withFeeCategory(mode === 'merge' ? mergeData(phone, incoming, choices) : incoming), today)
    try {
      return bringUpToDate(incoming, today)
    } catch {
      // A broken row: the daily tasks fail on it as well, so the version is shown as it is.
      return { data: incoming, caughtUp: 0, tooMany: null }
    }
  }
  const { data: result, caughtUp, tooMany } = outcome()

  const balancesOf = (data: AppData) => computeBalances(data.wallets, data.transactions, today)
  const now = balancesOf(phone)
  const after = balancesOf(result)
  // A wallet's balance depends on no opening but its own, so the other questions don't matter here.
  const balanceFrom = (id: string, opening: Opening) => computeBalances([{ id, ...opening }], result.transactions, today).get(id) ?? NaN
  const conflicts = mode === 'merge' ? openingConflicts(phone.wallets, incoming.wallets) : []
  const preview: RestorePreview = {
    mode,
    choices,
    today,
    now: totalsOf(phone, today),
    questions: conflicts.map((c) => ({ ...c, result: { phone: balanceFrom(c.id, c.phone), backup: balanceFrom(c.id, c.backup) } })),
    after: conflicts.some(({ id }) => !choices[id])
      ? undefined
      : {
          totals: totalsOf(result, today),
          wallets: [...result.wallets, ...phone.wallets.filter(({ id }) => !after.has(id))]
            .sort((a, b) => Number(a.archived) - Number(b.archived) || a.order - b.order)
            .map((w) => ({ id: w.id, name: w.name, person: isPerson(w), archived: w.archived, now: now.get(w.id), after: after.get(w.id) })),
          caughtUp,
          tooManyMissed: tooMany,
          nothingNew: mode === 'merge' && BACKUP_TABLES.every((table) => changedRows(phone[table], result[table]).length === 0),
        },
  }
  return { preview, data: mode === 'version' ? incoming : result }
}

export const samePreview = (a: RestorePreview, b: RestorePreview) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Restores a backup or an earlier version (FR-9.2, FR-9.6), after saving a snapshot of what is here now.
 * It is one transaction, so a failure anywhere leaves the old data exactly as it was. The plan
 * is made again from the data at that moment: unless it comes to the very preview the user
 * agreed to, nothing is saved and it rejects with a DataChangedError.
 */
export async function applyRestore(source: RestoreSource, preview: RestorePreview): Promise<void> {
  const { mode, choices } = preview
  await changeWithSnapshot(
    mode,
    async (phone) => {
      const { preview: current, data } = planRestore(phone, source.data, mode, choices, todayKey())
      if (!preview.after || !samePreview(current, preview)) throw new DataChangedError()
      const ofThisPhone = (await db.settings.toArray()).filter(isDeviceOnly)
      for (const table of BACKUP_TABLES) {
        if (mode !== 'merge') await db.table(table).clear()
        await db.table(table).bulkPut(mode === 'merge' ? changedRows(phone[table], data[table]) : data[table])
      }
      await db.settings.bulkPut(ofThisPhone)
      // Data from before onboarding was finished shouldn't send the user back to it.
      await setSetting('onboarded', true)
      // Amounts that were hidden here stay hidden, also when the data is of a phone that showed them (FR-4.4).
      if (settingsFromRows(phone.settings).hideBalance) await setSetting('hideBalance', true)
      // This phone now has what is in the file, so that file is its last backup.
      if (mode === 'replace') await markBackedUp(source)
      // A download from before this has other data in it.
      if (mode !== 'merge') await setSetting('unconfirmedBackup', undefined)
      // Older versions put the PIN in the file, and a PIN is guessed from its hash in no time.
      if (source.data.settings.some((row) => row.key === 'pinHash')) await setSetting('pinInOldBackup', true)
    },
    source.snapshotId,
  )
}

/** This phone stays registered for push. Everything else about it starts afresh, so the PIN goes too. */
const KEPT_BY_DELETE = new Set<SettingKey>(['pushEnabled', 'pushClientId', 'pushEndpoint'])

async function wipe(): Promise<void> {
  const kept = (await db.settings.toArray()).filter((row) => KEPT_BY_DELETE.has(row.key))
  for (const table of db.tables) await table.clear()
  await db.settings.bulkPut(kept)
  await ensureSeeded()
}

/**
 * "Hapus semua data" (FR-10.3): back to a fresh install, onboarding included. A snapshot is
 * saved first, unless the earlier versions have to go too. Those are deleted before the data
 * itself, so a failure can't leave copies behind in an app that looks empty.
 */
export async function deleteAllData({ snapshotsToo }: { snapshotsToo: boolean }): Promise<void> {
  if (!snapshotsToo) return changeWithSnapshot('delete', wipe)
  await oneAtATime(async () => {
    await deleteSnapshots()
    await db.transaction('rw', db.tables, wipe)
  })
}
