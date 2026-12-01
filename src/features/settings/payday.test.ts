import { describe, expect, it } from 'vitest'
import { choiceFromSettings, choiceToSetting } from './payday'

describe('payday choice', () => {
  it('treats a plain start day 1 as "Tidak tentu" (calendar months)', () => {
    expect(choiceFromSettings({ monthStartDay: 1 })).toEqual({ irregular: true, day: 1, weekend: 'none' })
    expect(choiceFromSettings({ monthStartDay: 1, paydayWeekend: 'before' }).irregular).toBe(false)
    expect(choiceFromSettings({ monthStartDay: 25, paydayWeekend: 'none' }).irregular).toBe(false)
  })

  it('stores "Tidak tentu" as day 1 without a weekend shift', () => {
    expect(choiceToSetting({ irregular: true, day: 25, weekend: 'before' })).toEqual({ day: 1, weekend: 'none' })
    expect(choiceToSetting({ irregular: false, day: 31, weekend: 'before' })).toEqual({ day: 31, weekend: 'before' })
  })
})
