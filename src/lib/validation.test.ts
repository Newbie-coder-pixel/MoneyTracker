import { describe, expect, it } from 'vitest'
import { MAX_AMOUNT } from './money'
import { amountProblem, dateProblem, MAX_INTERVAL, MAX_TIMES, needsNote, NOTE_MAX, noteProblem, parseWhole, scheduleProblem, validateTransaction } from './validation'

describe('validateTransaction (FR-1.2, FR-1.8)', () => {
  const expense = { type: 'expense' as const, amount: 25_000, categoryId: 'c', walletId: 'w' }

  it('accepts a complete entry', () => {
    expect(validateTransaction(expense)).toBeNull()
    expect(validateTransaction({ type: 'transfer', amount: 1, walletId: 'a', toWalletId: 'b' })).toBeNull()
  })

  it('needs a positive whole Rupiah amount up to the max', () => {
    expect(validateTransaction({ ...expense, amount: 0 })).toBe('Nominal harus lebih dari 0')
    expect(validateTransaction({ ...expense, amount: -1 })).toBe('Nominal harus lebih dari 0')
    expect(validateTransaction({ ...expense, amount: 1.5 })).toBe('Nominal harus lebih dari 0')
    expect(validateTransaction({ ...expense, amount: MAX_AMOUNT })).toBeNull()
    expect(validateTransaction({ ...expense, amount: MAX_AMOUNT + 1 })).toContain('maksimal')
  })

  it('says what is wrong with a text that is not an amount', () => {
    const WHOLE = 'Tulis nominal sebagai angka bulat tanpa desimal, misalnya 25.000.'
    expect(validateTransaction({ ...expense, amount: NaN })).toBe(WHOLE)
    expect(validateTransaction({ type: 'adjustment', amount: NaN, walletId: 'w' })).toBe(WHOLE)
    expect(amountProblem(1, undefined, NaN)).toBe(WHOLE)
    expect(amountProblem(1, undefined, 0, -5)).toBeNull()
  })

  it('lets an adjustment be signed', () => {
    expect(validateTransaction({ type: 'adjustment', amount: -5_000, walletId: 'w' })).toBeNull()
  })

  it('needs a wallet, and a category for expense, income and refund', () => {
    expect(validateTransaction({ ...expense, walletId: undefined })).toBe('Pilih dompet')
    for (const type of ['expense', 'income', 'refund'] as const)
      expect(validateTransaction({ ...expense, type, categoryId: undefined })).toBe('Pilih kategori')
  })

  it('needs two different wallets for a transfer', () => {
    expect(validateTransaction({ type: 'transfer', amount: 1, walletId: 'a' })).toBe('Pilih dompet tujuan')
    expect(validateTransaction({ type: 'transfer', amount: 1, walletId: 'a', toWalletId: 'a' })).toBe('Dompet asal dan tujuan harus berbeda')
  })

  it('caps the note length', () => {
    expect(validateTransaction({ ...expense, note: 'x'.repeat(NOTE_MAX) })).toBeNull()
    expect(validateTransaction({ ...expense, note: 'x'.repeat(NOTE_MAX + 1) })).toContain(`${NOTE_MAX}`)
  })
})

describe('noteProblem (FR-1.11)', () => {
  it('needs a note for expense, income and refund, and more than spaces', () => {
    for (const type of ['expense', 'income', 'refund'] as const) {
      expect(needsNote(type)).toBe(true)
      for (const note of ['', '   ', '\n\u00a0']) expect(noteProblem({ type, note })).toBe('Isi catatannya dulu.')
      expect(noteProblem({ type, note: ' Kopi ' })).toBeNull()
    }
  })

  it('lets a transfer and an adjustment go without', () => {
    for (const type of ['transfer', 'adjustment'] as const) expect([needsNote(type), noteProblem({ type, note: '' })]).toEqual([false, null])
  })

  it('is not in the check that schedules use as well: one without a note gets its name', () => {
    expect(validateTransaction({ type: 'expense', amount: 1, categoryId: 'c', walletId: 'w', note: '' })).toBeNull()
  })
})

describe('dates and counts typed in a form', () => {
  const YEAR = 'Tahun pada tanggal harus antara 2000 dan 2100.'

  it('needs a year from 2000 to 2100 in every date', () => {
    for (const date of ['2000-01-01', '2026-12-04', '2100-12-31', undefined]) expect(dateProblem(date)).toBeNull()
    for (const date of ['0002-12-04', '0202-12-04', '1999-12-31', '2101-01-01', '12026-12-04']) expect(dateProblem(date)).toBe(YEAR)
    expect(dateProblem('2026-12-04', '0202-12-04')).toBe(YEAR)
    expect(validateTransaction({ type: 'expense', amount: 1, categoryId: 'c', walletId: 'w', date: '0202-12-04' })).toBe(YEAR)
  })

  it('reads a count as it was typed: only a whole number is one, and it is never rounded or cut off', () => {
    expect(['1', '12', ' 7 ', '007', '0', '1500'].map(parseWhole)).toEqual([1, 12, 7, 7, 0, 1500])
    for (const text of ['1,5', '1.5', '1.000', '1 5', '', ' ', '-2', '+2', '1e2', '0x10', '2 bulan', '\uff11\uff12', 'Infinity']) expect(parseWhole(text), text).toBeNaN()
  })
})

describe('scheduleProblem (FR-7.2)', () => {
  const monthly = { startDate: '2026-12-01', interval: 1 }
  const [every, times] = ['Isi "Setiap" dengan angka bulat dari 1 sampai 99, tanpa koma atau titik.', 'Isi jumlah kalinya dengan angka bulat dari 1 sampai 999, tanpa koma atau titik.']

  it('takes every whole number up to its limit', () => {
    for (const interval of [1, 2, MAX_INTERVAL]) expect(scheduleProblem({ ...monthly, interval })).toBeNull()
    for (const maxCount of [undefined, 1, MAX_TIMES]) expect(scheduleProblem({ ...monthly, maxCount })).toBeNull()
  })

  it('says which number is not one, or is too high, instead of choosing another', () => {
    for (const interval of [NaN, 1.5, 0, -1, MAX_INTERVAL + 1, Infinity]) expect(scheduleProblem({ ...monthly, interval })).toBe(every)
    for (const maxCount of [NaN, 1.5, 0, -1, MAX_TIMES + 1, Infinity]) expect(scheduleProblem({ ...monthly, maxCount })).toBe(times)
  })

  it('needs the date of "Pada tanggal"', () => {
    expect(scheduleProblem({ ...monthly, endDate: '' })).toBe('Isi tanggal berakhirnya, atau pilih "Tidak pernah".')
    expect(scheduleProblem({ ...monthly, endDate: '2027-12-01' })).toBeNull()
  })

  it('does not end before it starts, but may end on its first day', () => {
    expect(scheduleProblem({ ...monthly, endDate: '2026-11-30' })).toBe('Tanggal berakhir tidak boleh sebelum tanggal mulai.')
    for (const endDate of ['2026-12-01', '2026-12-02', undefined]) expect(scheduleProblem({ ...monthly, endDate })).toBeNull()
    // The year of a date comes first: half typed it is before everything.
    expect(scheduleProblem({ ...monthly, endDate: '0202-12-04' })).toContain('Tahun pada tanggal')
  })
})
