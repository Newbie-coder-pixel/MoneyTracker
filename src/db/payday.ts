import { addDays, todayKey } from '../lib/dates'
import { monthPeriodByKey, overrideRange, periodConfig, scheduledStart } from '../lib/period'
import { checkBudgets } from './budgets'
import { getSettings, setSetting } from './settings'
import type { DateKey, WeekendRule } from './types'

/**
 * Saves the payday that every month period follows. One-off overrides were set
 * against the old schedule, so they are cleared. Budget flags are re-checked
 * because the current period's range may have changed.
 */
export async function savePayday(day: number, weekend: WeekendRule): Promise<void> {
  if (!Number.isInteger(day) || day < 1 || day > 31) throw new Error('Tanggal gajian harus 1–31.')
  await setSetting('monthStartDay', day)
  await setSetting('paydayWeekend', weekend)
  await setSetting('periodOverrides', undefined)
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
    if (start < min || start > max) throw new Error('Tanggal mulai hanya bisa digeser maksimal 7 hari.')
    overrides[key] = start
  }
  await setSetting('periodOverrides', Object.keys(overrides).length ? overrides : undefined)
  const after = start ?? scheduledStart(key, rule)
  // Days moved between this period and the previous one; re-check both.
  await checkBudgets([before, after, addDays(before, -1), addDays(after, -1), todayKey()])
}

/** Hides the one-time Beranda prompt without changing the payday. */
export async function dismissPaydayPrompt(): Promise<void> {
  await setSetting('paydayPromptDone', true)
}
