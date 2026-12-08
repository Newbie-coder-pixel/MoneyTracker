import { describe, expect, it } from 'vitest'
import { balanceRange, resolveScope, scopeRange } from './historyScope'

const payday30 = { day: 30, weekend: 'none' as const }
const today = '2026-12-01'

describe('Riwayat scope', () => {
  it('defaults to the current payday period', () => {
    const scope = resolveScope(null, {}, payday30, today)
    expect(scope).toEqual({ kind: 'period', period: { key: '2026-11', start: '2026-11-30', end: '2026-12-29' }, isCurrent: true, currentKey: '2026-11' })
    expect(scopeRange(scope)).toEqual({ from: '2026-11-30', to: '2026-12-29' })
  })

  it('opens a past period from the URL but never a future one', () => {
    expect(resolveScope('2026-10', {}, payday30, today)).toMatchObject({ kind: 'period', period: { start: '2026-10-30', end: '2026-11-29' }, isCurrent: false })
    expect(resolveScope('2027-03', {}, payday30, today)).toMatchObject({ kind: 'period', isCurrent: true })
    expect(resolveScope('rubbish', {}, payday30, today)).toMatchObject({ kind: 'period', isCurrent: true })
  })

  it('shows all time on request, and lets a filter date range win', () => {
    expect(resolveScope('semua', {}, payday30, today)).toEqual({ kind: 'all' })
    expect(scopeRange({ kind: 'all' })).toEqual({})
    expect(resolveScope('2026-10', { from: '2026-12-01' }, payday30, today)).toEqual({ kind: 'custom', from: '2026-12-01', to: undefined })
  })

  it('shows balances only for a closed range over all the money (or one wallet)', () => {
    const period = resolveScope(null, {}, payday30, today)
    expect(balanceRange(period, {})).toEqual({ start: '2026-11-30', end: '2026-12-29' })
    expect(balanceRange(period, { walletId: 'cash' })).not.toBeNull()
    expect(balanceRange(period, { q: 'kopi' })).toBeNull()
    expect(balanceRange(period, { type: 'expense' })).toBeNull()
    expect(balanceRange(period, { categoryIds: ['cat-food'] })).toBeNull()
    expect(balanceRange(period, { min: 0 })).toBeNull()
    expect(balanceRange({ kind: 'all' }, {})).toBeNull()
    expect(balanceRange({ kind: 'custom', from: '2026-12-01' }, {})).toBeNull()
    expect(balanceRange({ kind: 'custom', from: '2026-12-01', to: '2026-12-07' }, {})).toEqual({ start: '2026-12-01', end: '2026-12-07' })
  })
})
