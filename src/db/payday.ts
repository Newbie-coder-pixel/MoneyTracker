import { addDays, todayKey } from '../lib/dates'
import type { EarlySalary } from '../lib/earlySalary'
import { t } from '../i18n'
import { monthPeriodByKey, overrideRange, periodConfig, scheduledStart, type Period } from '../lib/period'
import { checkBudgets } from './budgets'
import { db } from './schema'
import { getSettings, setSetting } from './settings'
import type { DateKey, WeekendRule } from './types'

/**
 * Saves the payday that every month period follows. One-off overrides were set
 * against the old schedule, so they are cleared, and "Gaji sudah masuk?" has no
 * answer any more. Budget flags are re-checked because the current period's range
 * may have changed.
 */
export async function savePayday(day: number, weekend: WeekendRule): Promise<void> {
  if (!Number.isInteger(day) || day < 1 || day > 31) throw new Error(t().errors.paydayRange)
  await setSetting('monthStartDay', day)
  await setSetting('paydayWeekend', weekend)
  await setSetting('periodOverrides', undefined)
  await setSetting('answeredSalaries', undefined)
  await setSetting('paydayPromptDone', true)
  await checkBudgets([todayKey()])
}

/**
 * Moves the start of one period (salary paid early or late), within ±7 days of
 * its scheduled date. `start` undefined, or equal to the schedule, removes it.
 */
export async function setPeriodStart(key: string, start: DateKey | undefined): Promise<void> {
  const settings = await getSettings()
  const rule = periodConfig(settings)
  const before = monthPeriodByKey(key, rule).start
  const overrides = { ...settings.periodOverrides }
  if (!start || start === scheduledStart(key, rule)) {
    delete overrides[key]
  } else {
    const { min, max } = overrideRange(key, rule)
    if (start < min || start > max) throw new Error(t().errors.periodShiftMax)
    overrides[key] = start
  }
  await setSetting('periodOverrides', Object.keys(overrides).length ? overrides : undefined)
  const after = start ?? scheduledStart(key, rule)
  // Days moved between this period and the previous one; re-check both.
  await checkBudgets([before, after, addDays(before, -1), addDays(after, -1), todayKey()])
}

/** How many answers to "Gaji sudah masuk?" are kept: only salaries of the last week before a period are asked about. */
const ANSWERS_KEPT = 100

/** "Gaji sudah masuk?" was answered with no: it isn't asked again for this salary. */
export async function dismissSalary({ ids }: EarlySalary): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const { answeredSalaries = [] } = await getSettings()
    await setSetting('answeredSalaries', [...answeredSalaries, ...ids].slice(-ANSWERS_KEPT))
  })
}

/**
 * "Mulai periode baru" after an early salary (FR-4.5): moves the start of that period to its date, and
 * doesn't ask about it again. All or nothing. `undo` puts back the start and the question, and removes
 * the repeating budgets that this copied into the period, unless they were changed since, and what the
 * bell has said about the budgets of that period since then (`checkBudgets`).
 */
export async function startPeriodEarly(salary: EarlySalary): Promise<{ period: Period; undo: () => Promise<void> }> {
  const { ids, date, period: key } = salary
  // Everything that `setPeriodStart` reads and writes.
  const tables = [db.settings, db.budgets, db.transactions, db.categories, db.reminders]
  return db.transaction('rw', tables, async () => {
    const before = await getSettings()
    const [budgets, reminders] = await Promise.all([db.budgets.toCollection().primaryKeys(), db.reminders.toCollection().primaryKeys()])
    const there = new Set([...budgets, ...reminders])
    await setPeriodStart(key, date)
    await dismissSalary(salary)
    const copies = new Map((await db.budgets.filter(({ id }) => !there.has(id)).toArray()).map((copy) => [copy.id, copy]))
    const undo = () =>
      db.transaction('rw', tables, async () => {
        const now = await getSettings()
        // Moved again since, or another payday: there is no way back from that.
        if (monthPeriodByKey(key, periodConfig(now)).start !== date) return
        await setPeriodStart(key, before.periodOverrides?.[key])
        for (const { id, amount, autoRepeat } of await db.budgets.where('period').equals(key).toArray()) {
          const said = db.reminders.where('[kind+refId]').anyOf([80, 100].map((threshold) => ['budget', `${id}:${threshold}`]))
          await said.filter((reminder) => !there.has(reminder.id)).delete()
          const copy = copies.get(id)
          if (copy?.amount === amount && copy.autoRepeat === autoRepeat) await db.budgets.delete(id)
        }
        const answers = now.answeredSalaries?.filter((id) => !ids.includes(id))
        await setSetting('answeredSalaries', answers?.length ? answers : undefined)
      })
    return { period: monthPeriodByKey(key, periodConfig(await getSettings())), undo }
  })
}

/** Hides the one-time Beranda prompt without changing the payday. */
export async function dismissPaydayPrompt(): Promise<void> {
  await setSetting('paydayPromptDone', true)
}
