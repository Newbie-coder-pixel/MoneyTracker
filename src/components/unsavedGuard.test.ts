import { describe, expect, it } from 'vitest'
import { shouldGuardLeave, SKIP_UNSAVED_GUARD } from './unsavedGuard'

const settings = { pathname: '/lainnya/pengaturan' }

describe('shouldGuardLeave', () => {
  it('asks only when there are unsaved changes and the screen changes', () => {
    expect(shouldGuardLeave(true, settings, { pathname: '/lainnya' })).toBe(true)
    expect(shouldGuardLeave(false, settings, { pathname: '/lainnya' })).toBe(false)
  })

  it('keeps the draft for changes on the same screen, like opening the transaction sheet', () => {
    expect(shouldGuardLeave(true, settings, { pathname: '/lainnya/pengaturan' })).toBe(false)
  })

  it('lets a deliberate navigation through', () => {
    expect(shouldGuardLeave(true, settings, { pathname: '/', state: SKIP_UNSAVED_GUARD })).toBe(false)
    expect(shouldGuardLeave(true, settings, { pathname: '/', state: { other: 1 } })).toBe(true)
  })
})
