import type { DateKey, Transaction } from '../db/types'
import { t } from '../i18n'
import { addDays } from './dates'
import { compareNewestFirst } from './filter'
import { storedNote } from './systemNotes'
import { NOTE_MAX } from './validation'

/** How many suggestions are on the screen at once. */
export const MOST_SHOWN = 6
/** The user's own notes come before the built-in ones while they are used this often in this many days. */
const OFTEN = 2
const LATELY_DAYS = 90

/** Without the spaces that nobody means: around the note, and more than one in a row. */
const tidy = (note: string) => note.trim().replace(/\s+/g, ' ')
/** The same for notes that only differ in capitals and spaces. */
const keyOf = (note: string) => tidy(note).toLowerCase()

export const sameNote = (a: string, b: string): boolean => keyOf(a) === keyOf(b)

/** The built-in ones, which only the default categories have. */
function builtInNotes(categoryId: string): string[] {
  const notes: Record<string, string[]> = t().suggestedNotes
  return Object.hasOwn(notes, categoryId) ? notes[categoryId] : []
}

/**
 * Every note to suggest for a category, the best first (FR-1.11): the user's own that come back (the
 * most used, then the latest), the built-in ones, and the rest of the user's own, latest first. What
 * the app wrote itself is none of the user's: the notes of schedules and of admin fees.
 */
export function noteSuggestions(transactions: Transaction[], categoryId: string, today: DateKey): string[] {
  const since = addDays(today, -LATELY_DAYS)
  // More than the form takes only comes from a file that was made by hand.
  const written = transactions.filter((tx) => tx.categoryId === categoryId && !tx.recurringId && !tx.linkedId && storedNote(tx).length <= NOTE_MAX).sort(compareNewestFirst)
  const own = new Map<string, { note: string; lately: number }>()
  for (const tx of written) {
    const note = tidy(storedNote(tx))
    if (!note) continue
    const key = note.toLowerCase()
    // The newest comes by first, so this is how it was written last.
    const known = own.get(key) ?? { note, lately: 0 }
    if (tx.date >= since) known.lately++
    own.set(key, known)
  }
  const latest = [...own.values()]
  const often = latest.filter(({ lately }) => lately >= OFTEN).sort((a, b) => b.lately - a.lately)
  const all = new Map<string, string>()
  for (const note of [...often.map((one) => one.note), ...builtInNotes(categoryId), ...latest.map((one) => one.note)]) {
    const key = note.toLowerCase()
    if (!all.has(key)) all.set(key, note)
  }
  return [...all.values()]
}

/**
 * Those on the screen. While the user types (`typed`): the ones with that text in them, from all of
 * them. Otherwise the first ones, and with them the note that was stored or tapped last (`kept`), so
 * that it can be tapped again. A typed note gets no such place: the tap on "Simpan" is what ends the
 * typing, and it would miss the button if the list came back with a row more than it had before.
 */
export function shownSuggestions(all: string[], kept: string, typed?: string): string[] {
  const text = keyOf(typed ?? kept)
  if (typed !== undefined) return all.filter((one) => one.toLowerCase().includes(text)).slice(0, MOST_SHOWN)
  const at = all.findIndex((one) => one.toLowerCase() === text)
  return at < MOST_SHOWN ? all.slice(0, MOST_SHOWN) : [...all.slice(0, MOST_SHOWN - 1), all[at]]
}
