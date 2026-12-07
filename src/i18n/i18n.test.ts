import { afterEach, describe, expect, it } from 'vitest'
import { formatDayLong, formatRelativeDay } from '../lib/dates'
import { formatCompact, formatRupiah, parseAmountInput } from '../lib/money'
import { getLang, getLocale, setLang, t } from './index'
import { isLang, LANGS } from './lang'
import { en } from './messages/en'
import { id } from './messages/id'

afterEach(() => setLang('id'))

/** Every leaf of a dictionary as path → value, so two languages can be compared. */
function leaves(value: unknown, path = ''): Map<string, unknown> {
  const out = new Map<string, unknown>()
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) for (const [p, v] of leaves(child, `${path}.${key}`)) out.set(p, v)
  } else {
    out.set(path, value)
  }
  return out
}

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

describe('messages', () => {
  const idLeaves = leaves(id)
  const enLeaves = leaves(en)

  it('has the same keys in every language', () => {
    expect([...enLeaves.keys()].sort()).toEqual([...idLeaves.keys()].sort())
  })

  it('has the same kind of value, argument count and {placeholders} at every key', () => {
    for (const [path, idValue] of idLeaves) {
      const enValue = enLeaves.get(path)
      expect(typeof enValue, path).toBe(typeof idValue)
      if (typeof idValue === 'function') expect((enValue as () => unknown).length, path).toBe(idValue.length)
      if (typeof idValue === 'string') {
        expect(placeholders(enValue as string), path).toEqual(placeholders(idValue))
        expect(idValue.trim(), path).not.toBe('')
        expect((enValue as string).trim(), path).not.toBe('')
      }
    }
  })

  it('knows only the listed languages', () => {
    expect(LANGS.map((l) => l.code)).toEqual(['id', 'en'])
    expect(isLang('en')).toBe(true)
    expect(isLang('fr')).toBe(false)
    expect(isLang(null)).toBe(false)
  })
})

describe('switching the language', () => {
  it('starts in Indonesian', () => {
    expect(getLang()).toBe('id')
    expect(getLocale()).toBe('id-ID')
    expect(t().common.save).toBe('Simpan')
  })

  it('switches texts, numbers and dates together', () => {
    expect(formatRupiah(25_000)).toBe('Rp 25.000')
    expect(formatCompact(1_500_000)).toBe('1,5jt')
    expect(formatDayLong('2026-12-07')).toBe('Senin, 7 Des 2026')

    setLang('en')
    expect(t().common.save).toBe('Save')
    expect(formatRupiah(25_000)).toBe('Rp 25,000')
    expect(formatRupiah(-20_000)).toBe('-Rp 20,000')
    expect(formatCompact(350_000)).toBe('350K')
    expect(formatCompact(1_500_000)).toBe('1.5M')
    expect(formatCompact(2_000_000_000)).toBe('2B')
    expect(formatDayLong('2026-12-07')).toMatch(/^Monday/)
    expect(formatRelativeDay('2026-12-07', '2026-12-07')).toBe('Today')
    expect(formatRelativeDay('2026-12-06', '2026-12-07')).toBe('Yesterday')

    setLang('id')
    expect(formatRupiah(25_000)).toBe('Rp 25.000')
    expect(formatRelativeDay('2026-12-07', '2026-12-07')).toBe('Hari ini')
  })

  it('reads amounts typed in either format', () => {
    expect(parseAmountInput('25.000')).toBe(25_000)
    expect(parseAmountInput('25,000')).toBe(25_000)
  })

  it('ignores an unknown language', () => {
    setLang('fr' as never)
    expect(getLang()).toBe('id')
  })
})
