import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { monthPeriodByKey, periodConfig } from '../lib/period'
import { savePayday, setPeriodStart } from './payday'
import { db } from './schema'
import { getSettings } from './settings'

beforeEach(async () => {
  await db.delete()
  await db.open()
})

describe('payday actions', () => {
  it('saves the payday, marks the prompt done and clears old overrides', async () => {
    await db.settings.put({ key: 'periodOverrides', value: { '2026-12': '2026-12-20' } })
    await savePayday(31, 'before')
    const settings = await getSettings()
    expect(settings).toMatchObject({ monthStartDay: 31, paydayWeekend: 'before', paydayPromptDone: true })
    expect(settings.periodOverrides).toBeUndefined()
  })

  it('rejects a payday outside 1–31', async () => {
    await expect(savePayday(0, 'none')).rejects.toThrow()
    await expect(savePayday(32, 'none')).rejects.toThrow()
  })

  it('moves one period start within ±7 days and removes it again', async () => {
    await savePayday(25, 'none')
    await setPeriodStart('2026-12', '2026-12-22')
    let rule = periodConfig(await getSettings())
    expect(monthPeriodByKey('2026-12', rule).start).toBe('2026-12-22')
    expect(monthPeriodByKey('2026-11', rule).end).toBe('2026-12-21')

    await expect(setPeriodStart('2026-12', '2026-12-10')).rejects.toThrow('maksimal 7 hari')

    // Choosing the scheduled date (or none) removes the override.
    await setPeriodStart('2026-12', '2026-12-25')
    rule = periodConfig(await getSettings())
    expect(rule.overrides).toBeUndefined()
    expect(monthPeriodByKey('2026-12', rule).start).toBe('2026-12-25')
  })
})
