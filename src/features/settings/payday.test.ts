import { describe, expect, it } from 'vitest'
import { choiceFromSettings, choiceToSetting, samePayday } from './payday'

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

  it('compares choices by what they store, so switching back leaves nothing to save', () => {
    const saved = choiceFromSettings({ monthStartDay: 1 })
    expect(samePayday({ irregular: false, day: 25, weekend: 'before' }, saved)).toBe(false)
    expect(samePayday({ irregular: true, day: 25, weekend: 'before' }, saved)).toBe(true)
    expect(samePayday({ irregular: false, day: 25, weekend: 'after' }, { irregular: false, day: 25, weekend: 'before' })).toBe(false)
  })
})
