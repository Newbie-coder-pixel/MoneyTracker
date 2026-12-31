import { useSyncExternalStore } from 'react'
import { awayTooLong, type Moment } from '../lib/pin'

// The PIN lock and the cover for the app switcher (FR-10.2). The app stays mounted under both, so
// what was being typed and a file that was made are still there afterwards. The cover is a class of
// <html>, set right here: the phone may take its picture before React gets to draw anything.

/** Nothing is known until the settings are read. */
let hasPin: boolean | undefined
/** An app with a PIN starts locked. */
let locked = true
let hiddenAt: Moment | undefined

const page = document.documentElement
const listeners = new Set<() => void>()

export type LockState = 'unknown' | 'locked' | 'open'
const state = (): LockState => (hasPin === undefined ? 'unknown' : hasPin && locked ? 'locked' : 'open')

const changed = () => listeners.forEach((notify) => notify())

/** Whether a PIN is set. Only an app that starts with one is locked by that: one that is set later on locks from the next time on. */
export function followPin(isSet: boolean) {
  if (isSet === hasPin) return
  if (!isSet || hasPin === false) locked = false
  hasPin = isSet
  if (!isSet) uncover()
  changed()
}

export function unlock() {
  locked = false
  changed()
}

export function useLockState(): LockState {
  return useSyncExternalStore((notify) => {
    listeners.add(notify)
    return () => listeners.delete(notify)
  }, state)
}

const TAPS = ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'mouseup', 'click']

/** A tap on the cover takes it off and does nothing else: nobody can see what is underneath. */
function onTap(e: Event) {
  e.preventDefault()
  e.stopImmediatePropagation()
  if (e.type === 'touchend' || e.type === 'click') uncover()
}
const takeTaps = () => TAPS.forEach((type) => window.addEventListener(type, onTap, { capture: true, passive: false }))
const leaveTaps = () => TAPS.forEach((type) => window.removeEventListener(type, onTap, true))

const isCovered = () => page.classList.contains('covered')

function cover() {
  if (!hasPin || state() === 'locked') return
  page.classList.add('covered')
  takeTaps()
}

function uncover() {
  page.classList.remove('covered')
  leaveTaps()
}

document.addEventListener('visibilitychange', () => {
  const now = { date: Date.now(), page: performance.now() }
  if (document.visibilityState === 'hidden') {
    hiddenAt = now
    cover()
    return
  }
  // The lock is drawn before the phone shows anything, although the cover is off at once.
  if (hiddenAt && awayTooLong(hiddenAt, now)) {
    locked = true
    changed()
  }
  hiddenAt = undefined
  uncover()
})

// A phone may already show the app switcher while the app isn't hidden yet. On a computer, another
// window next to this one is nothing to hide from.
const LOOK_EVERY_MS = 500
/** A tap that gives the window its focus back is still a tap on the cover. */
const SAME_TAP_MS = 400

window.addEventListener('blur', () => {
  // The phone's own date picker takes the focus as well.
  if (!matchMedia('(pointer: coarse)').matches || document.activeElement?.matches('input[type="date"], input[type="time"]')) return
  cover()
  // Not every way back gives a "focus" event.
  const looking = setInterval(() => {
    if (isCovered() && !document.hasFocus()) return
    clearInterval(looking)
    if (document.visibilityState === 'visible') uncover()
  }, LOOK_EVERY_MS)
})
window.addEventListener('focus', () => {
  if (!isCovered()) return
  page.classList.remove('covered')
  setTimeout(() => !isCovered() && leaveTaps(), SAME_TAP_MS)
})

// An iPhone says nothing at all when only its app switcher opens. What it does do is take the
// touch away from the page when it is a swipe up from the bottom edge. Nothing says when the
// switcher is closed again either, so this cover stays until a tap.
const EDGE_PX = 44
if ('standalone' in navigator) {
  let fromEdge = false
  window.addEventListener('touchstart', (e) => (fromEdge = e.touches[0].clientY > window.innerHeight - EDGE_PX), { capture: true, passive: true })
  window.addEventListener('touchcancel', () => fromEdge && cover(), true)
}
