import { afterEach, describe, expect, it, vi } from 'vitest'
import withoutNote from '../../e2e/fixtures/backup-2026-12-31-locked.json'
import { setLang } from '../i18n'
import { checkBackup, type BackupFile } from './backup'
import { fromBase64Url, toBase64Url } from './base64'
import { CannotOpenError, checkProtected, isSmartPunctuation, ITERATIONS, MAX_ITERATIONS, openProtected, passwordProblem, plainTyping, protectBackup, strongPassword } from './protectedBackup'

afterEach(() => {
  setLang('id')
  vi.restoreAllMocks()
})

const PASSWORD = 'kucing oren 77'
const backup = {
  app: 'money-tracker',
  schemaVersion: 1,
  exportedAt: '2026-12-30T03:00:00.000Z',
  // The note ends in half an emoji, which can't be written as UTF-8 by itself.
  data: { wallets: [{ id: 'bca', name: 'Tabungan Rahasia', initialBalance: 5_123_456 }], transactions: [{ note: 'Kado 🎁 café \ud83d' }] },
} as unknown as BackupFile

type Json = Record<string, unknown>
/** A protected backup the way it comes back from its file. */
const saved = async (password = PASSWORD): Promise<Json> => JSON.parse(JSON.stringify(await protectBackup(backup, password)))
const open = async (json: Json, password = PASSWORD) => {
  const check = checkProtected(json)
  if (!check?.ok) throw new Error(check?.error ?? 'Not a protected backup')
  return openProtected(check.content, password)
}

describe('a protected backup', () => {
  it('opens with its password and is exactly what was put in', async () => {
    expect(await open(await saved())).toEqual(backup)
  })

  it('has nothing outside the encryption but a note and what is needed to open it', async () => {
    const json = await saved()
    expect(Object.keys(json).sort()).toEqual(['app', 'content', 'iterations', 'iv', 'note', 'protected', 'salt'])
    const text = JSON.stringify(json)
    for (const secret of ['Tabungan', 'Rahasia', '5123456', '2026-12-30', 'exportedAt', 'schemaVersion', PASSWORD, 'kucing']) expect(text).not.toContain(secret)
  })

  it('starts with a note in both languages for whoever opens it in another app, whatever language this one is in', async () => {
    const note = ['Backup ini terkunci dengan password. Buka di Money Tracker, di bagian Pulihkan.', 'This backup is locked with a password. Open it in Money Tracker, under Restore (Pulihkan).']
    for (const lang of ['en', 'id'] as const) {
      setLang(lang)
      const json = await saved()
      expect(Object.keys(json)[0]).toBe('note')
      expect(json.note).toEqual(note)
    }
  })

  it('opens the same without that note, as in files that were made before there was one', async () => {
    // A real file of the version before, with made-up data.
    expect(withoutNote).not.toHaveProperty('note')
    expect(checkBackup(await open(withoutNote), 1)).toMatchObject({ ok: true, file: { data: { transactions: [{ amount: 20_000, note: 'Kopi contoh' }] } } })
  })

  it('gets a new salt and IV every time, and a key that takes long to guess', async () => {
    const [one, two] = [await saved(), await saved()]
    for (const field of ['salt', 'iv', 'content']) expect(one[field]).not.toBe(two[field])
    expect(fromBase64Url(one.salt as string)).toHaveLength(16)
    expect(fromBase64Url(one.iv as string)).toHaveLength(12)
    expect(one.iterations).toBe(ITERATIONS)
    expect(ITERATIONS).toBeGreaterThanOrEqual(600_000)
  })

  it('stays closed for any other password', async () => {
    const json = await saved()
    for (const wrong of ['kucing oren 78', 'Kucing oren 77', 'kucing oren 77 ', ' kucing oren 77', 'kucingoren77', '']) await expect(open(json, wrong)).rejects.toThrow(CannotOpenError)
  })

  it('stays closed when anything in the file was changed', async () => {
    const json = await saved()
    const flip = (field: string, at: number) => {
      const bytes = fromBase64Url(json[field] as string)
      bytes[at < 0 ? bytes.length + at : at] ^= 1
      return { ...json, [field]: toBase64Url(bytes) }
    }
    const changed = [flip('content', 0), flip('content', 200), flip('content', -1), flip('salt', 0), flip('iv', 0), { ...json, iterations: ITERATIONS + 1 }, { ...json, content: (json.content as string).slice(0, -40) }]
    for (const file of changed) await expect(open(file)).rejects.toThrow('Password salah, atau filenya rusak')
    expect(await open(json)).toEqual(backup)
  })

  it('takes an accented letter typed as one character or as two, and keeps a space at the end', async () => {
    const [oneCharacter, twoCharacters] = ['kopi caf\u00e9 1 ', 'kopi cafe\u0301 1 ']
    for (const [made, typed] of [[oneCharacter, twoCharacters], [twoCharacters, oneCharacter]]) {
      const json = await saved(made)
      expect(await open(json, made)).toEqual(backup)
      expect(await open(json, typed)).toEqual(backup)
      for (const other of [typed.trimEnd(), 'kopi cafe 1 ']) await expect(open(json, other)).rejects.toThrow(CannotOpenError)
    }
  })

  it('still opens with a password that a new file no longer gets, exactly as it was', async () => {
    // Older versions took smart punctuation and a space at either end.
    for (const older of ['it’s—ok “77”', ' kucing oren 77 ', '1234567 ']) {
      const json = await saved(older)
      expect(await open(json, older)).toEqual(backup)
      await expect(open(json, plainTyping('', older).trim())).rejects.toThrow(CannotOpenError)
    }
  })
})

describe('checkProtected', () => {
  it('leaves every other file to the normal check', () => {
    for (const json of [backup, null, [], 'x', {}, { app: 'lain', protected: 1 }]) expect(checkProtected(json)).toBeUndefined()
  })

  it('refuses a file that asks for more work than this app ever does, before doing any of it', async () => {
    const json = await saved()
    const damaged = { ok: false, error: expect.stringContaining('rusak') }
    for (const iterations of [MAX_ITERATIONS + 1, 1e15, 0, -1, 600_000.5, '600000', null]) expect(checkProtected({ ...json, iterations })).toEqual(damaged)
    // Every file says how much it takes, so it still opens once new ones take more.
    for (const iterations of [1, ITERATIONS - 1, MAX_ITERATIONS]) expect(checkProtected({ ...json, iterations })).toMatchObject({ ok: true })
  })

  it('refuses a damaged file without asking for its password, and one of a newer app with the reason', async () => {
    const json = await saved()
    const damaged = { ok: false, error: expect.stringContaining('rusak') }
    for (const field of ['salt', 'iv', 'content']) for (const value of [undefined, '', 5, 'bukan base64!']) expect(checkProtected({ ...json, [field]: value })).toEqual(damaged)
    for (const version of [0, '1', null]) expect(checkProtected({ ...json, protected: version })).toEqual(damaged)
    expect(checkProtected({ ...json, protected: 2 })).toEqual({ ok: false, error: expect.stringContaining('versi aplikasi yang lebih baru') })
  })
})

describe('passwordProblem', () => {
  it('needs 8 characters, however they are stored', () => {
    for (const enough of ['12345678', "it's--ok", 'kaféku12'.normalize('NFC'), 'kaféku12'.normalize('NFD')]) expect(passwordProblem(enough), enough).toBeNull()
    // Seven letters, although one of them is stored as two characters; and four that take up eight.
    for (const short of ['', '1234567', 'kaféku1'.normalize('NFD'), '🐈🐈🐈🐈']) expect(passwordProblem(short), short).toBe('Password minimal 8 karakter.')
  })

  it('refuses a space at the start or end, which nobody sees, and takes one in between', () => {
    for (const text of [' kucing oren', 'kucing oren ', '  kucing oren  ', '\tkucing oren', 'kucing oren\u00a0', '        ', '1234567 ']) {
      expect(passwordProblem(text), JSON.stringify(text)).toBe('Password tidak boleh diawali atau diakhiri spasi. Hapus spasi itu, lalu coba lagi.')
    }
    for (const text of ['kucing oren 77', 'a      b']) expect(passwordProblem(text), text).toBeNull()
  })
})

describe('plainTyping', () => {
  it('puts the plain characters back that smart punctuation has changed', () => {
    const typed: [before: string, after: string, plain: string][] = [
      ['it', 'it’', "it'"],
      ['', '‘', "'"],
      ['', '“', '"'],
      ['"ok', '"ok”', '"ok"'],
      // The dash takes the place of the first hyphen. Which of the two it is depends on the phone.
      ["it's-", "it's—", "it's--"],
      ["it's-", "it's–", "it's--"],
      // A third hyphen, after the first two were put back.
      ['a--', 'a-—', 'a---'],
      // A suggestion above the keyboard is typed as a whole.
      ['kopi ', 'kopi it’s—ok', "kopi it's--ok"],
    ]
    for (const [before, after, plain] of typed) expect(plainTyping(before, after), after).toBe(plain)
  })

  it('leaves what was there before, because a pasted password is kept somewhere else just like that', () => {
    const pasted = 'it’s—ok'
    expect(plainTyping(pasted, `${pasted} 77`)).toBe(`${pasted} 77`)
    expect(plainTyping(pasted, `${pasted}”`)).toBe(`${pasted}"`)
    // Something was deleted at the end, or typed in the middle: up to there it is the same text.
    for (const upTo of ['it’s—', 'it’', '']) expect(plainTyping(pasted, upTo)).toBe(upTo)
    expect(plainTyping(pasted, 'it’s—“')).toBe('it’s—"')
  })

  it('changes nothing else', () => {
    for (const text of ["it's--ok", 'kopi café 77', 'cafe\u0301', '🐈 kucing', 'a-b_c…', '`´„«»', ' a  b ']) expect(plainTyping('', text), text).toBe(text)
  })
})

describe('isSmartPunctuation', () => {
  it('is only true for the characters that are put back, not for a text replacement that has one of them', () => {
    for (const text of ['’', '‘', '“', '”', '–', '—', '”—']) expect(isSmartPunctuation(text), text).toBe(true)
    for (const text of ['', "'", '--', 'I’m on my way', 'it’s', null]) expect(isSmartPunctuation(text), String(text)).toBe(false)
  })
})

describe('strongPassword', () => {
  it('is long enough, in groups, and has no two letters that look alike', () => {
    const made = Array.from({ length: 400 }, strongPassword)
    for (const password of made) expect(password).toMatch(/^([a-z]{4}-){5}[a-z]{4}$/)
    expect(new Set(made).size).toBe(made.length)
    const used = new Set(made.join('').replaceAll('-', ''))
    expect(24 * Math.log2(used.size)).toBeGreaterThanOrEqual(100)
    for (const pair of ['il', 'gq', 'uv']) expect([...pair].filter((letter) => used.has(letter)).length, pair).toBeLessThan(2)
    // Lowercase letters only: nothing to mistake for a digit, and on a phone no second keyboard for each of them.
    expect(used.has('o')).toBe(false)
    expect(passwordProblem(made[0])).toBeNull()
  })

  it('comes from the random numbers of the browser, and no letter comes up more often than another', () => {
    const weak = vi.spyOn(Math, 'random')
    let byte = 0
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((bytes) => {
      ;(bytes as Uint8Array)[0] = byte++ % 256
      return bytes
    })
    // Every byte twice is enough for 21 passwords, with each of the 21 letters in them just as often: the four bytes that don't divide evenly are thrown away.
    const letters = Array.from({ length: 21 }, strongPassword).join('').replaceAll('-', '')
    expect(byte).toBe(2 * 256 - 4)
    const times = [...new Set(letters)].map((letter) => letters.split(letter).length - 1)
    expect(times).toEqual(Array(21).fill(24))
    expect(weak).not.toHaveBeenCalled()
  })
})
