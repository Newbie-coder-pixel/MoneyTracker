import { expect, it } from 'vitest'
import { isLoggedToday } from './loggedToday'

it('counts what was entered by hand since midnight, and no schedule', () => {
  const now = new Date(2026, 8, 30, 21, 5)
  const at = (day: number, hour: number, minute: number) => new Date(2026, 8, day, hour, minute).getTime()
  expect(isLoggedToday([], now)).toBe(false)
  expect(isLoggedToday([{ createdAt: at(29, 23, 59) }], now)).toBe(false)
  expect(isLoggedToday([{ createdAt: at(30, 0, 0) }], now)).toBe(true)
  expect(isLoggedToday([{ createdAt: at(30, 8, 0), recurringId: 'r' }], now)).toBe(false)
  expect(isLoggedToday([{ createdAt: at(29, 8, 0) }, { createdAt: at(30, 20, 0) }], now)).toBe(true)
})
