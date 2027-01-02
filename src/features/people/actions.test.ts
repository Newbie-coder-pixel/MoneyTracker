import { describe, expect, it } from 'vitest'
import { actionsFor, canLetOff } from './actions'

describe('what can be done with a person (FR-11.3)', () => {
  it('has all four, the ones that fit the balance first', () => {
    expect(actionsFor(300_000, false)).toEqual(['receive', 'lend', 'borrow', 'payBack'])
    expect(actionsFor(-50_000, false)).toEqual(['payBack', 'borrow', 'lend', 'receive'])
    expect(actionsFor(0, false)).toEqual(['lend', 'borrow', 'receive', 'payBack'])
  })

  it('has them in the same order with the eye closed, because that would say who owes whom (FR-4.4)', () => {
    for (const balance of [300_000, -50_000, 0]) expect(actionsFor(balance, true)).toEqual(['lend', 'receive', 'borrow', 'payBack'])
  })

  it('lets off only what is owed, and says nothing about that with the eye closed', () => {
    expect([300_000, -50_000, 0].map((balance) => canLetOff(balance, false))).toEqual([true, true, false])
    expect([300_000, -50_000, 0].map((balance) => canLetOff(balance, true))).toEqual([true, true, true])
  })
})
