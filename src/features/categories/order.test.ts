import { describe, expect, it } from 'vitest'
import { applyOrder, moveId, sameOrder } from './order'

const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]

describe('category draft order', () => {
  it('shows the draft order, then items it does not know yet', () => {
    expect(applyOrder(items, undefined).map((i) => i.id)).toEqual(['a', 'b', 'c'])
    expect(applyOrder(items, ['c', 'a']).map((i) => i.id)).toEqual(['c', 'a', 'b'])
    expect(applyOrder(items, ['gone', 'b']).map((i) => i.id)).toEqual(['b', 'a', 'c'])
  })

  it('moves one place and stops at the ends', () => {
    expect(moveId(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c'])
    expect(moveId(['a', 'b', 'c'], 'b', 1)).toEqual(['a', 'c', 'b'])
    expect(moveId(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c'])
    expect(moveId(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b', 'c'])
  })

  it('moving back and forth leaves nothing to save', () => {
    const ids = ['a', 'b', 'c']
    expect(sameOrder(moveId(moveId(ids, 'b', -1), 'b', 1), ids)).toBe(true)
    expect(sameOrder(moveId(ids, 'b', -1), ids)).toBe(false)
  })
})
