import { delayAfter, hashPin, isOldHash, leftOfDelay, newSalt, verifyPin } from '../lib/pin'
import { serial } from '../lib/serial'
import { db } from './schema'
import { getSettings, setSetting } from './settings'
import type { PinTries } from './types'

/** Wrong PINs in a row, and what is left of the delay after the last one (ms). */
export interface WrongPins {
  wrong: number
  wait: number
}
export type PinAnswer = { right: true } | ({ right: false } & WrongPins)

/**
 * The wrong PINs as this page knows them. The delay ends by the page's own clock, which goes on as
 * it was when the date of the phone is changed. Not `stored` on a phone that was too full for it.
 */
let here: { tries: PinTries; until: number; stored: boolean } | undefined

const startingNow = (tries: PinTries, stored: boolean) => ({ tries, until: performance.now() + tries.left, stored })
const same = (a: PinTries, b: PinTries) => a.wrong === b.wrong && a.left === b.left && a.at === b.at

export const delayLeft = (): number => (here ? Math.max(0, here.until - performance.now()) : 0)

/**
 * Goes by what is stored, which may be from another tab or from before the app was closed. Then the
 * date of the phone is all there is to tell how much of the delay is over.
 */
function follow(stored: PinTries | undefined): void {
  if (here && !here.stored) return
  if (!stored) here = undefined
  else if (!here || !same(here.tries, stored)) here = { tries: stored, until: performance.now() + leftOfDelay(stored, Date.now()), stored: true }
}

/** To show before anything is tried. A screen may have older settings, so what this page knows already goes before those. */
export function wrongPins(stored: PinTries | undefined): WrongPins {
  if (!here) follow(stored)
  return { wrong: here?.tries.wrong ?? 0, wait: delayLeft() }
}

/** Counts one more wrong PIN and stores it, unless the delay after the last one isn't over: then it says no. */
async function countWrong(): Promise<boolean> {
  const oneMore = (): PinTries => {
    const wrong = (here?.tries.wrong ?? 0) + 1
    return { wrong, left: delayAfter(wrong), at: Date.now() }
  }
  try {
    const counted = await db.transaction('rw', db.settings, async () => {
      follow((await getSettings()).pinTries)
      if (delayLeft() > 0) return null
      const tries = oneMore()
      await setSetting('pinTries', tries)
      return tries
    })
    if (counted) here = startingNow(counted, true)
    return !!counted
  } catch (e) {
    // A full phone. The right PIN must open it all the same, so it counts for as long as the app is open.
    console.error('Storing a wrong PIN failed', e)
    if (delayLeft() > 0) return false
    here = startingNow(oneMore(), false)
    return true
  }
}

/** Makes the hash the way this version does, unless the PIN was changed in the meantime. */
async function upgradeHash(pin: string, old: string): Promise<void> {
  const pinSalt = newSalt()
  const pinHash = await hashPin(pin, pinSalt)
  await db.transaction('rw', db.settings, async () => {
    if ((await getSettings()).pinHash !== old) return
    await setSetting('pinSalt', pinSalt)
    await setSetting('pinHash', pinHash)
  })
}

/**
 * Whether this is the PIN (FR-10.2). It is counted as a wrong one, and stored, before the answer
 * is known, so closing the app at that moment doesn't skip it; the right one takes that back.
 * During a delay nothing is tried.
 */
export const tryPin = serial(async (pin: string): Promise<PinAnswer> => {
  const { pinHash, pinSalt = '' } = await getSettings()
  if (pinHash === undefined) return { right: true }
  if (!(await countWrong()) || !(await verifyPin(pin, pinSalt, pinHash))) return { right: false, wrong: here?.tries.wrong ?? 0, wait: delayLeft() }
  await forgetWrongPins()
  if (isOldHash(pinHash)) await upgradeHash(pin, pinHash).catch((e) => console.error('The old PIN hash stays', e))
  return { right: true }
})

/** After the right PIN or Face ID. */
export async function forgetWrongPins(): Promise<void> {
  here = undefined
  await setSetting('pinTries', undefined).catch((e) => console.error('Forgetting the wrong PINs failed', e))
}

/**
 * Stores what is left of the delay, every few seconds while it lasts. The date of the phone may be
 * set back, and after a restart the delay goes on from here. The clock of the page may stand still
 * while the phone sleeps, so it is stored with the date at which this much should have been left:
 * once the app was closed, the time that it slept counts after all.
 */
export async function storeDelay(): Promise<void> {
  const known = here
  if (!known?.stored) return
  const left = delayLeft()
  const tries = { wrong: known.tries.wrong, left, at: Math.min(Date.now(), known.tries.at + known.tries.left - left) }
  const stored = await db.transaction('rw', db.settings, async () => {
    const { pinTries } = await getSettings()
    if (!pinTries || !same(pinTries, known.tries)) return false
    await setSetting('pinTries', tries)
    return true
  })
  if (stored && here === known) here = { ...known, tries }
}

/** Sets a new PIN or changes it. A failure leaves the old one, whole. */
export async function savePin(pin: string): Promise<void> {
  const pinSalt = newSalt()
  const pinHash = await hashPin(pin, pinSalt)
  await db.transaction('rw', db.settings, async () => {
    // A leftover credential (e.g. kept through a restore) must not switch itself on with a new PIN.
    if (!(await getSettings()).pinHash) await setSetting('biometricCredentialId', undefined)
    await setSetting('pinSalt', pinSalt)
    await setSetting('pinHash', pinHash)
    await setSetting('pinTries', undefined)
  })
  here = undefined
}

export async function removePin(): Promise<void> {
  await db.settings.bulkDelete(['pinHash', 'pinSalt', 'pinTries', 'biometricCredentialId'])
  here = undefined
}
