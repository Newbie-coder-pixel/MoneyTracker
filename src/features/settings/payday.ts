import type { WeekendRule } from '../../db/types'
import { t } from '../../i18n'

/** What the payday picker edits. "Tidak tentu" is a plain calendar month (day 1, no weekend shift). */
export interface PaydayChoice {
  irregular: boolean
  day: number
  weekend: WeekendRule
}

export const LAST_DAY = 31

/** Payday choices in the current language; `short` is what the day grid shows. */
export function dayOptions(): { value: number; label: string; short: string }[] {
  const m = t()
  return [
    ...Array.from({ length: 30 }, (_, i) => ({ value: i + 1, label: m.dates.dayOfMonth(i + 1), short: String(i + 1) })),
    { value: LAST_DAY, label: m.payday.lastDay, short: m.payday.lastDayShort },
  ]
}

export function weekendOptions(): { value: WeekendRule; label: string }[] {
  const { weekend } = t().payday
  return [
    { value: 'before', label: weekend.before },
    { value: 'after', label: weekend.after },
    { value: 'none', label: weekend.none },
  ]
}

export function choiceFromSettings(settings: { monthStartDay: number; paydayWeekend?: WeekendRule }): PaydayChoice {
  const weekend = settings.paydayWeekend ?? 'none'
  return { irregular: settings.monthStartDay === 1 && weekend === 'none', day: settings.monthStartDay, weekend }
}

/** The values to store: "Tidak tentu" always means calendar months. */
export function choiceToSetting(choice: PaydayChoice): { day: number; weekend: WeekendRule } {
  return choice.irregular ? { day: 1, weekend: 'none' } : { day: choice.day, weekend: choice.weekend }
}

/** Whether two choices store the same setting (a "Tidak tentu" draft equals a saved day 1). */
export function samePayday(a: PaydayChoice, b: PaydayChoice): boolean {
  const x = choiceToSetting(a)
  const y = choiceToSetting(b)
  return x.day === y.day && x.weekend === y.weekend
}
