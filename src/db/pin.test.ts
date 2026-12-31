import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import withPin from '../../e2e/fixtures/backup-2026-08-20-with-pin.json'
import { hashPin, isOldHash } from '../lib/pin'
import type * as Pin from './pin'
import type * as Schema from './schema'
import type { PinTries, SettingKey, SettingRow } from './types'

const SECOND = 1000
const MINUTE = 60 * SECOND

/** The date of the phone, and the clock that only the page has. */
let date = 0
let page = 0
const pass = (ms: number) => {
  date += ms
  page += ms
}

let pin: typeof Pin
let db: (typeof Schema)['db']
/** The app is closed and opened again: only what was stored is still known. */
async function restartApp() {
  vi.resetModules()
  page = 0
  pin = await import('./pin')
  db = (await import('./schema')).db
}

const setting = async (key: SettingKey) => (await db.settings.get(key))?.value
const tries = async () => (await setting('pinTries')) as PinTries | undefined
const store = (rows: Partial<Record<SettingKey, unknown>>) => db.settings.bulkPut(Object.entries(rows).map(([key, value]) => ({ key, value }) as SettingRow))
/** A PIN whose hash takes no time, and which counts as old. */
const lockWith = async (code: string) => store({ pinHash: await hashPin(code, 'salt', 1), pinSalt: 'salt' })
const enterWrong = async (times: number) => {
  let answer: Pin.PinAnswer = { right: true }
  for (let i = 0; i < times; i++) answer = await pin.tryPin('9999')
  return answer
}

beforeEach(async () => {
  date = Date.parse('2026-12-31T10:00:00')
  vi.spyOn(Date, 'now').mockImplementation(() => date)
  vi.spyOn(performance, 'now').mockImplementation(() => page)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  await restartApp()
  await db.settings.clear()
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('a wrong PIN', () => {
  it('is stored before the answer is known, so closing the app does not skip it', async () => {
    await lockWith('1234')
    const known: unknown[] = []
    const check = crypto.subtle.deriveBits.bind(crypto.subtle)
    vi.spyOn(crypto.subtle, 'deriveBits').mockImplementation(async (...args) => {
      // Read by another connection, as the app would after it was closed right here.
      known.push((await tries())?.wrong)
      return check(...args)
    })
    expect(await pin.tryPin('9999')).toEqual({ right: false, wrong: 1, wait: 0 })
    expect(await pin.tryPin('9998')).toEqual({ right: false, wrong: 2, wait: 0 })
    expect(known).toEqual([1, 2])
  })

  it('is followed by a delay from the 5th on, and nothing is tried or counted while it lasts', async () => {
    await lockWith('1234')
    expect(await enterWrong(4)).toEqual({ right: false, wrong: 4, wait: 0 })
    const waits = [30 * SECOND, MINUTE, 5 * MINUTE, 15 * MINUTE, 15 * MINUTE]
    for (const [i, wait] of waits.entries()) {
      expect(await pin.tryPin('9999')).toEqual({ right: false, wrong: 5 + i, wait })
      pass(wait - 1)
      expect(await pin.tryPin('1234')).toEqual({ right: false, wrong: 5 + i, wait: 1 })
      pass(1)
    }
    expect(await pin.tryPin('1234')).toEqual({ right: true })
    expect(await tries()).toBeUndefined()
  })

  it('starts from one again after the right PIN, and after Face ID', async () => {
    await lockWith('1234')
    await enterWrong(4)
    await pin.tryPin('1234')
    expect(await enterWrong(4)).toEqual({ right: false, wrong: 4, wait: 0 })
    await enterWrong(1)
    expect(pin.delayLeft()).toBe(30 * SECOND)
    await pin.forgetWrongPins()
    expect([await tries(), pin.delayLeft()]).toEqual([undefined, 0])
    expect(await enterWrong(1)).toEqual({ right: false, wrong: 1, wait: 0 })
  })

  it('counts each one, also when two tabs try at the same moment', async () => {
    await lockWith('1234')
    await enterWrong(3)
    const tabs = [pin]
    for (let i = 0; i < 3; i++) {
      await restartApp()
      tabs.push(pin)
    }
    const checked = vi.spyOn(crypto.subtle, 'deriveBits')
    const answers = await Promise.all(tabs.map((tab) => tab.tryPin('9999')))
    // The 4th and the 5th were checked, and then there is a delay for the other two.
    expect(checked).toHaveBeenCalledTimes(2)
    expect((await tries())?.wrong).toBe(5)
    expect(answers.map((a) => !a.right && a.wrong).sort()).toEqual([4, 5, 5, 5])
    expect(await tabs[0].tryPin('1234')).toMatchObject({ right: false, wrong: 5 })
  })

  it('counts on a full phone too, as long as the app is open, and the right PIN still opens', async () => {
    await lockWith('1234')
    await enterWrong(3)
    vi.spyOn(db.settings, 'put').mockRejectedValue(new DOMException('full', 'QuotaExceededError'))
    expect(await enterWrong(1)).toEqual({ right: false, wrong: 4, wait: 0 })
    expect(await enterWrong(1)).toEqual({ right: false, wrong: 5, wait: 30 * SECOND })
    expect(pin.wrongPins(await tries())).toEqual({ wrong: 5, wait: 30 * SECOND })
    pass(30 * SECOND)
    expect(await pin.tryPin('1234')).toEqual({ right: true })
    expect(await tries()).toBeUndefined()
  })
})

describe('a delay', () => {
  beforeEach(async () => {
    await lockWith('1234')
    await store({ pinTries: { wrong: 7, left: 0, at: date } })
    expect(await enterWrong(1)).toEqual({ right: false, wrong: 8, wait: 15 * MINUTE })
  })

  it('goes on after the app was closed', async () => {
    await restartApp()
    expect(pin.wrongPins(await tries())).toEqual({ wrong: 8, wait: 15 * MINUTE })
    date += 14 * MINUTE
    await restartApp()
    expect(pin.wrongPins(await tries())).toEqual({ wrong: 8, wait: MINUTE })
    expect(await pin.tryPin('1234')).toEqual({ right: false, wrong: 8, wait: MINUTE })
    pass(MINUTE)
    expect(await pin.tryPin('1234')).toEqual({ right: true })
  })

  it('does not end early when the clock of the phone is set forward while the app is open', async () => {
    pass(MINUTE)
    date += 24 * 60 * MINUTE
    expect(await pin.tryPin('1234')).toEqual({ right: false, wrong: 8, wait: 14 * MINUTE })
    await pin.storeDelay()
    expect(await pin.tryPin('1234')).toEqual({ right: false, wrong: 8, wait: 14 * MINUTE })
    pass(14 * MINUTE)
    expect(await pin.tryPin('1234')).toEqual({ right: true })
  })

  it('stands still while the phone sleeps with the app open, but ends in time once the app was closed', async () => {
    pass(MINUTE)
    await pin.storeDelay()
    // Only the date goes on during sleep. Seen from the app, somebody may as well have changed it.
    date += 20 * MINUTE
    await pin.storeDelay()
    pass(SECOND)
    await pin.storeDelay()
    expect(pin.delayLeft()).toBe(14 * MINUTE - SECOND)
    await restartApp()
    expect(pin.wrongPins(await tries())).toEqual({ wrong: 8, wait: 0 })
  })

  it('is not shortened by a screen that still has older settings, whatever the clock says', async () => {
    const before = { wrong: 7, left: 0, at: date }
    date += 24 * 60 * MINUTE
    for (const older of [before, undefined]) {
      expect(pin.wrongPins(older)).toEqual({ wrong: 8, wait: 15 * MINUTE })
      expect(await pin.tryPin('1234')).toEqual({ right: false, wrong: 8, wait: 15 * MINUTE })
    }
  })

  it('never takes longer when the clock is set back, whether the app stays open or not', async () => {
    pass(5 * MINUTE)
    await pin.storeDelay()
    date -= 365 * 24 * 60 * MINUTE
    expect(pin.delayLeft()).toBe(10 * MINUTE)
    // Closed now: what was stored last counts, and goes on from there by the new clock.
    await restartApp()
    expect(pin.wrongPins(await tries()).wait).toBe(10 * MINUTE)
    await pin.storeDelay()
    date += 4 * MINUTE
    await restartApp()
    expect(pin.wrongPins(await tries()).wait).toBe(6 * MINUTE)
    pass(6 * MINUTE)
    expect(await pin.tryPin('1234')).toEqual({ right: true })
  })

  it('is taken over from another tab', async () => {
    const other = pin
    await restartApp()
    pin.wrongPins(await tries())
    pass(15 * MINUTE)
    await enterWrong(1)
    expect(await other.tryPin('1234')).toEqual({ right: false, wrong: 9, wait: 15 * MINUTE })
  })

  it('is not written back once Face ID ended it', async () => {
    await Promise.all([pin.storeDelay(), pin.forgetWrongPins(), pin.storeDelay()])
    await pin.storeDelay()
    expect([await tries(), pin.delayLeft()]).toEqual([undefined, 0])
  })
})

describe('the hash of an older version', () => {
  const old = Object.fromEntries(withPin.data.settings.map(({ key, value }) => [key, value]))
  const stored = async () => ({ pinHash: await setting('pinHash'), pinSalt: await setting('pinSalt') })
  const asOld = { pinHash: old.pinHash, pinSalt: old.pinSalt }
  beforeEach(() => store(asOld))

  it('is replaced after the right PIN, with a new salt', async () => {
    expect(await pin.tryPin('1235')).toMatchObject({ right: false })
    expect(await stored()).toEqual(asOld)
    expect(await pin.tryPin('1234')).toEqual({ right: true })
    const now = await stored()
    expect(isOldHash(now.pinHash as string)).toBe(false)
    expect(now.pinSalt).not.toBe(old.pinSalt)
    await restartApp()
    expect(await pin.tryPin('1235')).toMatchObject({ right: false })
    expect(await pin.tryPin('1234')).toEqual({ right: true })
    // Once is enough.
    expect(await stored()).toEqual(now)
  })

  it('stays, and the PIN keeps working, when the new one cannot be made', async () => {
    vi.spyOn(crypto.subtle, 'deriveBits').mockRejectedValue(new Error('not here'))
    expect(await pin.tryPin('1234')).toEqual({ right: true })
    expect(await stored()).toEqual(asOld)
    expect(await pin.tryPin('1234')).toEqual({ right: true })
  })

  it('stays whole when only half of the new one can be stored', async () => {
    const put = db.settings.put.bind(db.settings)
    for (const failing of ['pinHash', 'pinSalt']) {
      const spy = vi.spyOn(db.settings, 'put').mockImplementation(((row: SettingRow) => (row.key === failing ? Promise.reject(new Error('full')) : put(row))) as typeof put)
      expect(await pin.tryPin('1234')).toEqual({ right: true })
      spy.mockRestore()
      expect(await stored()).toEqual(asOld)
    }
    expect(await pin.tryPin('1234')).toEqual({ right: true })
    expect(isOldHash((await stored()).pinHash as string)).toBe(false)
  })

  it('does not come back over a PIN that was changed in the meantime', async () => {
    const make = crypto.subtle.deriveBits.bind(crypto.subtle)
    vi.spyOn(crypto.subtle, 'deriveBits').mockImplementationOnce(async (...args) => {
      await store({ pinHash: 'pbkdf2:1:other', pinSalt: 'other' })
      return make(...args)
    })
    await pin.tryPin('1234')
    expect(await stored()).toEqual({ pinHash: 'pbkdf2:1:other', pinSalt: 'other' })
  })
})

describe('setting, changing and removing the PIN', () => {
  it('forgets the wrong ones, and keeps Face ID only with a PIN that was changed', async () => {
    await store({ biometricCredentialId: 'left over', pinTries: { wrong: 9, left: MINUTE, at: date } })
    await pin.savePin('2468')
    expect([await tries(), await setting('biometricCredentialId'), pin.delayLeft()]).toEqual([undefined, undefined, 0])
    expect(await pin.tryPin('2468')).toEqual({ right: true })

    await store({ biometricCredentialId: 'mine' })
    await pin.savePin('1357')
    expect(await setting('biometricCredentialId')).toBe('mine')
    expect([(await pin.tryPin('2468')).right, (await pin.tryPin('1357')).right]).toEqual([false, true])

    await pin.removePin()
    expect(await db.settings.toArray()).toEqual([])
  })

  it('is all or nothing: a PIN that cannot be stored leaves the old one', async () => {
    await pin.savePin('2468')
    const put = db.settings.put.bind(db.settings)
    vi.spyOn(db.settings, 'put').mockImplementation(((row: SettingRow) => (row.key === 'pinHash' ? Promise.reject(new Error('full')) : put(row))) as typeof put)
    await expect(pin.savePin('1357')).rejects.toThrow('full')
    expect(await pin.tryPin('2468')).toEqual({ right: true })
  })
})
