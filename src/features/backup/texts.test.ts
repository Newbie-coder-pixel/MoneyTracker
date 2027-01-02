import { describe, expect, it } from 'vitest'
import { moneyFor } from '../../lib/money'
import { MIN_DATE } from '../../lib/validation'
import { owedBeforeText, owedText } from './texts'

const [shown, hidden] = [moneyFor(false), moneyFor(true)]

describe('a person in a restore (FR-11.7)', () => {
  it('is said in words, also when a broken row makes it impossible to add up', () => {
    expect([300_000, -50_000, 0, NaN].map((amount) => owedText(amount, shown))).toEqual(['berutang ke kamu Rp\u00a0300.000', 'kamu berutang Rp\u00a050.000', 'tidak ada utang', 'tidak bisa dihitung'])
    expect([300_000, NaN].map((amount) => owedText(amount, shown, 'Riski'))).toEqual(['Riski berutang ke kamu Rp 300.000', 'tidak bisa dihitung'])
  })

  it('has what was owed before with its date, and no date when there was nothing', () => {
    expect(owedBeforeText({ initialBalance: -80_000, initialDate: '2026-12-15' }, shown)).toBe('kamu berutang Rp\u00a080.000 sejak 15 Des 2026')
    expect(owedBeforeText({ initialBalance: 0, initialDate: MIN_DATE }, shown)).toBe('Belum ada utang sebelumnya')
  })

  it('says the same whatever it is with the eye closed', () => {
    const openings = [{ initialBalance: -80_000, initialDate: '2026-12-15' }, { initialBalance: 0, initialDate: MIN_DATE }, { initialBalance: 5, initialDate: '2026-12-16' }]
    expect(new Set(openings.map((opening) => owedBeforeText(opening, hidden)))).toEqual(new Set(['Rp ••••••']))
    expect(new Set([300_000, -50_000, 0].map((amount) => owedText(amount, hidden, 'Riski')))).toEqual(new Set(['Riski Rp ••••••']))
  })
})
