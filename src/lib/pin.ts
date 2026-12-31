import type { PinTries } from '../db/types'

/**
 * PIN lock (FR-10.2). It only hides the screen; the data itself is not encrypted. The hash is slow
 * to make, because there are few PINs to try, and says how it was made, so it can be made slower
 * later on.
 */

export const PIN_MIN = 4
export const PIN_MAX = 6
/** Lock again after this long in the background. */
export const AUTO_LOCK_MS = 60_000
export const PIN_ITERATIONS = 600_000

const toHex = (bytes: ArrayBuffer | Uint8Array) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
const bytesOf = (text: string) => new TextEncoder().encode(text)

export function newSalt(): string {
  return toHex(crypto.getRandomValues(new Uint8Array(16)))
}

/** "pbkdf2:600000:" and the hash. */
export async function hashPin(pin: string, salt: string, iterations = PIN_ITERATIONS): Promise<string> {
  const key = await crypto.subtle.importKey('raw', bytesOf(pin), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytesOf(salt), iterations }, key, 256)
  return `pbkdf2:${iterations}:${toHex(bits)}`
}

/** What older versions stored: the bare SHA-256 of "salt:pin". */
const firstHash = async (pin: string, salt: string) => toHex(await crypto.subtle.digest('SHA-256', bytesOf(`${salt}:${pin}`)))

export async function verifyPin(pin: string, salt: string, hash: string): Promise<boolean> {
  const [kind, iterations] = hash.split(':')
  return hash === (kind === 'pbkdf2' ? await hashPin(pin, salt, Number(iterations)) : await firstHash(pin, salt))
}

/** Made by an older version, so it is made again once the PIN is known. */
export const isOldHash = (hash: string) => !hash.startsWith(`pbkdf2:${PIN_ITERATIONS}:`)

export const isValidPin = (pin: string) => new RegExp(`^\\d{${PIN_MIN},${PIN_MAX}}$`).test(pin)

/** A moment by the clock of the phone, and by the one of the page, which nobody can change. In ms. */
export interface Moment {
  date: number
  page: number
}

/**
 * Whether the app has to lock after being in the background since then. The clock of the page may
 * stand still while the phone sleeps, so the one that says it took longest counts.
 */
export const awayTooLong = (since: Moment, now: Moment): boolean => now.date < since.date || Math.max(now.date - since.date, now.page - since.page) >= AUTO_LOCK_MS

/** The wrong PIN that is the first to be followed by a delay. */
const FIRST_DELAYED = 5
/** One after another for every wrong PIN from then on; the last one stays. */
const DELAYS = [30_000, 60_000, 5 * 60_000, 15 * 60_000]

/** How long to wait after this many wrong PINs in a row, in ms. */
export const delayAfter = (wrong: number): number => (wrong < FIRST_DELAYED ? 0 : DELAYS[Math.min(wrong - FIRST_DELAYED, DELAYS.length - 1)])

/**
 * What is left of the delay at this moment by the phone's clock. A clock that was set back takes
 * nothing off, and nothing makes it longer than the delay itself.
 */
export function leftOfDelay({ wrong, left, at }: PinTries, now: number): number {
  const whole = delayAfter(wrong)
  const rest = left - Math.max(0, now - at)
  return Number.isNaN(rest) ? whole : Math.min(Math.max(0, rest), whole)
}

/** "4:59", rounded up, so that it only says 0:00 when it is over. */
export function formatDelay(ms: number): string {
  const seconds = Math.ceil(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
