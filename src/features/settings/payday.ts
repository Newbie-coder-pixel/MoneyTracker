import type { WeekendRule } from '../../db/types'

/** What the payday picker edits. "Tidak tentu" is a plain calendar month (day 1, no weekend shift). */
export interface PaydayChoice {
  irregular: boolean
  day: number
  weekend: WeekendRule
}

export const LAST_DAY = 31

/** `short` is what the day grid shows. */
export const DAY_OPTIONS: { value: number; label: string; short: string }[] = [
  ...Array.from({ length: 30 }, (_, i) => ({ value: i + 1, label: `Tgl ${i + 1}`, short: String(i + 1) })),
  { value: LAST_DAY, label: 'Akhir bulan (tgl terakhir)', short: 'Akhir' },
]

export const WEEKEND_OPTIONS: { value: WeekendRule; label: string }[] = [
  { value: 'before', label: 'Jumat sebelumnya' },
  { value: 'after', label: 'Senin sesudahnya' },
  { value: 'none', label: 'Tetap di tanggal itu' },
]

export function choiceFromSettings(settings: { monthStartDay: number; paydayWeekend?: WeekendRule }): PaydayChoice {
  const weekend = settings.paydayWeekend ?? 'none'
  return { irregular: settings.monthStartDay === 1 && weekend === 'none', day: settings.monthStartDay, weekend }
}

/** The values to store: "Tidak tentu" always means calendar months. */
export function choiceToSetting(choice: PaydayChoice): { day: number; weekend: WeekendRule } {
  return choice.irregular ? { day: 1, weekend: 'none' } : { day: choice.day, weekend: choice.weekend }
}
