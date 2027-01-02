import { describe, expect, it } from 'vitest'
import type { Transaction, Wallet } from '../../db/types'
import { beforeOf, beforeProblem, leftInArchive, namesake, openingDate, openingOf } from './personForm'

describe('what was owed before (FR-11.2)', () => {
  it('is a question and an amount without a sign, and back again', () => {
    for (const opening of [300_000, -50_000, 0]) expect(openingOf(beforeOf(opening), Math.abs(opening))).toBe(opening)
    expect([300_000, -50_000, 0].map(beforeOf)).toEqual(['owesMe', 'iOwe', 'none'])
  })

  it('is nothing with "Tidak ada", whatever is still in the field', () => {
    expect(openingOf('none', 300_000)).toBe(0)
    expect([300_000, -5, NaN].map((amount) => beforeProblem('none', amount))).toEqual([null, null, null])
  })

  it('needs an amount with any other answer, and one that can be read only one way', () => {
    for (const before of ['owesMe', 'iOwe'] as const) {
      expect(beforeProblem(before, 300_000)).toBeNull()
      expect(beforeProblem(before, 0)).toBe('Isi berapa utangnya, atau pilih "Tidak ada".')
      expect(beforeProblem(before, NaN)).toMatch(/angka bulat/)
      expect(beforeProblem(before, -25_000)).toMatch(/tanpa tanda minus/)
    }
  })

  it('starts today, or with the first thing that was recorded with them', () => {
    expect(openingDate([], '2026-12-15')).toBe('2026-12-15')
    expect(openingDate([{ date: '2026-12-10' }, { date: '2026-12-03' }, { date: '2026-12-20' }], '2026-12-15')).toBe('2026-12-03')
    // Only "Terjadwal": the opening amount can't start after today.
    expect(openingDate([{ date: '2026-12-20' }], '2026-12-15')).toBe('2026-12-15')
  })
})

describe('what an answer leaves with someone who is archived (FR-3.8)', () => {
  const riski: Wallet = { id: 'riski', name: 'Riski', type: 'person', color: '#000', icon: 'x', initialBalance: 0, initialDate: '2000-01-01', includeInTotal: false, archived: true, order: 1, createdAt: 0 }
  const move = (date: string, walletId: string, toWalletId: string): Transaction => ({ id: date, type: 'transfer', amount: 100_000, walletId, toWalletId, date, time: '10:00', note: '', createdAt: 0, updatedAt: 0 })
  const theirs = [move('2026-12-03', 'bca', 'riski'), move('2026-12-10', 'riski', 'bca')]
  const today = '2026-12-15'

  it('is the amount on top of everything that was recorded since', () => {
    expect(leftInArchive(riski, theirs, 0, today, today)).toBe(0)
    expect(leftInArchive(riski, theirs, -300_000, '2026-12-03', today)).toBe(-300_000)
    // The loan is before this date, so only what was paid back counts.
    expect(leftInArchive(riski, theirs, 100_000, '2026-12-05', today)).toBe(0)
  })

  it('is nothing for someone who is not archived, or is only being added, or while the amount cannot be read', () => {
    expect(leftInArchive({ ...riski, archived: false }, theirs, 50_000, today, today)).toBe(0)
    expect(leftInArchive(undefined, [], 50_000, today, today)).toBe(0)
    expect(leftInArchive(riski, theirs, NaN, today, today)).toBe(0)
  })
})

describe('two people with the same name', () => {
  const people = [{ id: 'a', name: 'Riski' }, { id: 'b', name: 'Dina' }]

  it('are noticed whatever the capitals and spaces', () => {
    expect(namesake(people, ' riski ')?.id).toBe('a')
    expect(namesake(people, 'Riski P')).toBeUndefined()
    expect(namesake(people, '')).toBeUndefined()
  })

  it('are not one and the same person who is being changed', () => {
    expect(namesake(people, 'Riski', 'a')).toBeUndefined()
    expect(namesake(people, 'Dina', 'a')?.id).toBe('b')
  })
})
