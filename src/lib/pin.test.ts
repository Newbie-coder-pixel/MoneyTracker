import { describe, expect, it } from 'vitest'
import withPin from '../../e2e/fixtures/backup-2026-08-20-with-pin.json'
import { AUTO_LOCK_MS, awayTooLong, delayAfter, formatDelay, hashPin, isOldHash, isValidPin, leftOfDelay, newSalt, PIN_ITERATIONS, verifyPin } from './pin'

const minutes = (n: number) => n * 60_000

describe('pin', () => {
  it('hashes with PBKDF2 and a random salt, and verifies', async () => {
    const salt = newSalt()
    const hash = await hashPin('1234', salt)
    expect(hash).toMatch(new RegExp(`^pbkdf2:${PIN_ITERATIONS}:[0-9a-f]{64}$`))
    expect(PIN_ITERATIONS).toBeGreaterThanOrEqual(600_000)
    expect(await verifyPin('1234', salt, hash)).toBe(true)
    expect(await verifyPin('4321', salt, hash)).toBe(false)
    const other = newSalt()
    expect(other).not.toBe(salt)
    expect(await hashPin('1234', other)).not.toBe(hash)
    expect(isOldHash(hash)).toBe(false)
  })

  it('is PBKDF2-HMAC-SHA-256 as everyone else computes it', async () => {
    // RFC 7914, section 11: password "passwd", salt "salt", 1 iteration.
    expect(await hashPin('passwd', 'salt', 1)).toBe('pbkdf2:1:55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc')
  })

  it('still knows the PIN of an older version, and says that its hash is old', async () => {
    const setting = (key: string) => withPin.data.settings.find((row) => row.key === key)?.value as string
    expect(await verifyPin('1234', setting('pinSalt'), setting('pinHash'))).toBe(true)
    expect(await verifyPin('1235', setting('pinSalt'), setting('pinHash'))).toBe(false)
    expect(isOldHash(setting('pinHash'))).toBe(true)
    // One with fewer iterations, once there are more, is checked with its own number.
    const fewer = await hashPin('1234', 'salt', 1000)
    expect([await verifyPin('1234', 'salt', fewer), isOldHash(fewer)]).toEqual([true, true])
  })

  it('accepts 4–6 digits only', () => {
    expect(isValidPin('1234')).toBe(true)
    expect(isValidPin('123456')).toBe(true)
    expect(isValidPin('123')).toBe(false)
    expect(isValidPin('1234567')).toBe(false)
    expect(isValidPin('12a4')).toBe(false)
  })
})

describe('locking after a time in the background', () => {
  const from = { date: 1_000_000, page: 5000 }
  const after = (date: number, page: number) => awayTooLong(from, { date: from.date + date, page: from.page + page })

  it('counts by the clock that says it took longest: one may have stood still, the other may have been changed', () => {
    expect(after(AUTO_LOCK_MS - 1, AUTO_LOCK_MS - 1)).toBe(false)
    expect(after(AUTO_LOCK_MS, 0)).toBe(true)
    expect(after(0, AUTO_LOCK_MS)).toBe(true)
  })

  it('does not trust a clock that went back', () => {
    expect(after(-1, 10)).toBe(true)
  })
})

describe('the delay after wrong PINs', () => {
  it('starts at the 5th and stays at 15 minutes', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 100].map(delayAfter)).toEqual([0, 0, 0, 0, 30_000, minutes(1), minutes(5), minutes(15), minutes(15), minutes(15)])
  })

  it('goes on after the app was closed', () => {
    const tries = { wrong: 7, left: minutes(5), at: 1_000_000 }
    expect(leftOfDelay(tries, 1_000_000)).toBe(minutes(5))
    expect(leftOfDelay(tries, 1_000_000 + minutes(4))).toBe(minutes(1))
    expect(leftOfDelay(tries, 1_000_000 + minutes(9))).toBe(0)
  })

  it('never gets longer, whatever the clock or the stored numbers say', () => {
    expect(leftOfDelay({ wrong: 8, left: minutes(15), at: 1_000_000 }, 5)).toBe(minutes(15))
    expect(leftOfDelay({ wrong: 5, left: minutes(99), at: 0 }, 0)).toBe(30_000)
    expect(leftOfDelay({ wrong: 8, left: Infinity, at: 0 }, 0)).toBe(minutes(15))
    expect(leftOfDelay({ wrong: 3, left: minutes(15), at: 0 }, 0)).toBe(0)
    for (const bad of [NaN, undefined, 'x']) expect(leftOfDelay({ wrong: 8, left: bad as number, at: bad as number }, 0)).toBe(minutes(15))
  })

  it('is shown in minutes and seconds, and only as 0:00 when it is over', () => {
    expect([minutes(15), minutes(1), 59_001, 30_000, 1, 0].map(formatDelay)).toEqual(['15:00', '1:00', '1:00', '0:30', '0:01', '0:00'])
  })
})
