import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './schema'
import type { SettingKey, SettingRow, Settings } from './types'

export const DEFAULT_SETTINGS: Settings = {
  monthStartDay: 1,
  paydayWeekend: 'none',
  hideBalance: false,
  amountToKeep: 0,
  dailyReminderTime: '21:00',
  onboarded: false,
  pushEnabled: false,
}

/** `fromEntries`, because assigning a row "__proto__", from a crafted backup, would bring in any setting it likes. */
export const settingsFromRows = (rows: SettingRow[]): Settings => ({ ...DEFAULT_SETTINGS, ...Object.fromEntries(rows.map(({ key, value }) => [key, value])) })

export async function getSettings(): Promise<Settings> {
  return settingsFromRows(await db.settings.toArray())
}

export async function setSetting<K extends SettingKey>(key: K, value: Settings[K]): Promise<void> {
  if (value === undefined) await db.settings.delete(key)
  else await db.settings.put({ key, value } as SettingRow)
}

/** Live settings with defaults applied; undefined while the first read is in flight. */
export function useSettings(): Settings | undefined {
  return useLiveQuery(getSettings)
}
