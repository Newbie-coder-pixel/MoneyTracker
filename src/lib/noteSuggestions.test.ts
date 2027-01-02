import { afterEach, describe, expect, it } from 'vitest'
import { ADMIN_FEE_CATEGORY_ID, type Transaction } from '../db/types'
import { setLang } from '../i18n'
import { en } from '../i18n/messages/en'
import { id } from '../i18n/messages/id'
import { MOST_SHOWN, noteSuggestions, sameNote, shownSuggestions } from './noteSuggestions'
import { NOTE_MAX } from './validation'

const TODAY = '2026-12-30'
/** 90 days before it. */
const DAY_90 = '2026-10-01'
const DAY_91 = '2026-09-30'
const FOOD = ['Sarapan', 'Makan siang', 'Makan malam', 'Kopi', 'Camilan']

let made = 0
const tx = (note: string, date: string, over: Partial<Transaction> = {}): Transaction => {
  made++
  return { id: `t${made}`, type: 'expense', amount: 1_000, categoryId: 'cat-food', walletId: 'w', date, time: '12:00', note, createdAt: made, updatedAt: made, ...over }
}
/** The same note on each of these days. */
const on = (note: string, ...dates: string[]) => dates.map((date) => tx(note, date))
const suggest = (transactions: Transaction[], categoryId = 'cat-food') => noteSuggestions(transactions, categoryId, TODAY)

afterEach(() => setLang('id'))

describe('the order of the suggestions for a note (FR-1.11)', () => {
  it('starts with the built-in ones while the user has none', () => {
    expect(suggest([])).toEqual(FOOD)
  })

  it('puts own notes that were used at least twice lately first, then the built-in ones, then the rest, latest first', () => {
    const all = [
      ...on('Nasi goreng', '2026-12-01', '2026-12-02', '2026-12-03'),
      ...on('Bakso', '2026-12-04', '2026-12-20'),
      ...on('Soto', '2026-12-05', '2026-12-10'),
      ...on('Kado kue', '2026-12-29'),
      ...on('Sate', '2026-11-11'),
    ]
    // The most used, and of two that were used as often the latest.
    expect(suggest(all)).toEqual(['Nasi goreng', 'Bakso', 'Soto', ...FOOD, 'Kado kue', 'Sate'])
  })

  it('only counts the last 90 days, so a habit that ended sinks below the built-in ones', () => {
    const old = on('Warteg', '2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04')
    expect(suggest([...old, ...on('Bakso', DAY_90, TODAY)])).toEqual(['Bakso', ...FOOD, 'Warteg'])
    expect(suggest([...old, ...on('Bakso', DAY_91, TODAY)])).toEqual([...FOOD, 'Bakso', 'Warteg'])
  })

  it('counts the same text with other capitals or spaces as one, and shows how it was written last', () => {
    const all = [tx('nasi  goreng', '2026-12-10'), tx('Nasi Goreng', '2026-12-20'), tx(' NASI GORENG ', '2026-12-01')]
    expect(suggest(all)).toEqual(['Nasi Goreng', ...FOOD])
    expect(sameNote(' nasi  Goreng', 'Nasi goreng ')).toBe(true)
    expect(sameNote('Nasi goreng', 'Nasi goreng 2')).toBe(false)
  })

  it('decides by the time, and then by when it was entered, which of two is the latest', () => {
    const [evening, morning] = [tx('bakso', TODAY, { time: '19:00' }), tx('BAKSO', TODAY, { time: '08:00' })]
    expect(suggest([evening, morning])[0]).toBe('bakso')
    const [first, second] = [tx('soto', TODAY, { createdAt: 1_798_000_000_001 }), tx('SOTO', TODAY, { createdAt: 1_798_000_000_002 })]
    expect(suggest([second, first])[0]).toBe('SOTO')
  })

  it('shows a built-in one only once: where it comes first, as the user writes it', () => {
    // Used once it stays at its own place; used twice it is one of the user's own.
    expect(suggest(on('kopi', TODAY))).toEqual(FOOD)
    expect(suggest(on('kopi', TODAY, TODAY))).toEqual(['kopi', 'Sarapan', 'Makan siang', 'Makan malam', 'Camilan'])
  })

  it('shows all own notes of a category without built-in ones, and nothing for one without notes', () => {
    const own = (note: string, ...dates: string[]) => on(note, ...dates).map((t) => ({ ...t, categoryId: 'mine' }))
    expect(suggest([...own('Pakan kucing', '2026-12-01'), ...own('Pasir', '2026-12-20'), ...own('Vaksin', '2026-02-01', '2026-02-02')], 'mine')).toEqual(['Pasir', 'Pakan kucing', 'Vaksin'])
    expect(suggest(on('Nasi goreng', TODAY), 'mine')).toEqual([])
    // "Lainnya" has none either, and neither has a name that every object knows.
    for (const category of ['cat-other-expense', 'cat-other-income', 'constructor', '__proto__']) expect(suggest([], category), category).toEqual([])
  })

  it('takes the notes of that category only, its refunds included', () => {
    const all = [...on('Pesanan batal', '2026-12-28', '2026-12-29').map((t) => ({ ...t, type: 'refund' as const })), ...on('Bensin', TODAY, TODAY).map((t) => ({ ...t, categoryId: 'cat-transport' }))]
    expect(suggest(all)).toEqual(['Pesanan batal', ...FOOD])
  })

  it('leaves out what the app wrote itself: the fee of a transfer and the transactions of a schedule', () => {
    const fee = { categoryId: ADMIN_FEE_CATEGORY_ID, linkedId: 'transfer' }
    const fees = on('Biaya admin transfer', '2026-12-28', '2026-12-29').map((t) => ({ ...t, ...fee }))
    expect(suggest(fees, ADMIN_FEE_CATEGORY_ID)).toEqual(id.suggestedNotes[ADMIN_FEE_CATEGORY_ID])
    expect(suggest(on('Katering', '2026-12-28', '2026-12-29').map((t) => ({ ...t, recurringId: 'r' })))).toEqual(FOOD)
  })

  it('leaves out rows without a note, with something else there, and with more than the form takes', () => {
    const odd = [undefined, null, 7, { a: 1 }, '', '   ', 'x'.repeat(NOTE_MAX + 1)].flatMap((note) => on(note as string, '2026-12-28', '2026-12-29'))
    expect(suggest(odd)).toEqual(FOOD)
    expect(suggest(on('x'.repeat(NOTE_MAX), '2026-12-28', '2026-12-29'))).toEqual(['x'.repeat(NOTE_MAX), ...FOOD])
  })

  it('follows the language, while notes that were tapped before stay as they are', () => {
    setLang('en')
    expect(suggest(on('Kopi', '2026-12-28', '2026-12-29'))).toEqual(['Kopi', 'Breakfast', 'Lunch', 'Dinner', 'Coffee', 'Snacks'])
  })
})

describe('the suggestions that are on the screen', () => {
  const many = ['Kopi susu', 'Nasi goreng', 'Es kopi', 'Bakso', 'Soto', 'Sate', 'Roti', 'Kopi Tubruk']

  it('are the first six while nobody types', () => {
    expect(MOST_SHOWN).toBe(6)
    for (const kept of ['', '  ', 'Bakso', 'Pizza', 'Kopi']) expect(shownSuggestions(many, kept), kept).toEqual(many.slice(0, 6))
    expect(shownSuggestions(['Pakan'], 'x')).toEqual(['Pakan'])
  })

  it('have the one that was stored or tapped among them, in the last place when it comes from further down', () => {
    for (const kept of ['Kopi Tubruk', ' kopi  tubruk ']) expect(shownSuggestions(many, kept)).toEqual([...many.slice(0, 5), 'Kopi Tubruk'])
  })

  it('are those with the text in them while it is typed, whatever its capitals and spaces, also from further down', () => {
    expect(shownSuggestions(many, '', 'KOPI')).toEqual(['Kopi susu', 'Es kopi', 'Kopi Tubruk'])
    expect(shownSuggestions(many, '', ' kopi   tub')).toEqual(['Kopi Tubruk'])
    expect(shownSuggestions(many, '', 'pizza')).toEqual([])
    expect(shownSuggestions(many, '', '')).toEqual(many.slice(0, 6))
    // No more than six, and none that only has its place because it was tapped before.
    expect(shownSuggestions(many, 'Kopi Tubruk', 'o')).toEqual(['Kopi susu', 'Nasi goreng', 'Es kopi', 'Bakso', 'Soto', 'Roti'])
  })
})

describe('the built-in suggestions', () => {
  it('are there for every default category but "Lainnya", short, different, and no more than fit', () => {
    for (const { seed, suggestedNotes } of [id, en]) {
      const without = ['cat-other-expense', 'cat-other-income']
      expect(Object.keys(suggestedNotes).sort()).toEqual(Object.keys(seed.categories).filter((category) => !without.includes(category)).sort())
      for (const [category, notes] of Object.entries(suggestedNotes)) {
        expect(notes.length, category).toBeGreaterThanOrEqual(3)
        expect(notes.length, category).toBeLessThanOrEqual(MOST_SHOWN)
        expect(new Set(notes.map((note) => note.toLowerCase())).size, category).toBe(notes.length)
        for (const note of notes) {
          expect(note.trim(), category).toBe(note)
          expect(note.length, note).toBeLessThanOrEqual(25)
        }
      }
    }
  })
})
