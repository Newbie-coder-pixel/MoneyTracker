import { allMessages, t } from '../i18n'
import { BACKUP_APP_ID, isObject, type BackupFile } from './backup'
import { fromBase64Url, toBase64Url } from './base64'

/** The version of the format below: PBKDF2 with SHA-256 makes the key, AES-GCM (256 bits) encrypts. */
const FORMAT = 1

/** Each guess at a password costs this much work. A new file says so itself, so raising it leaves the older ones readable. */
export const ITERATIONS = 600_000
/** More than this app ever uses. A file that asks for it is damaged or made to freeze the phone. */
export const MAX_ITERATIONS = 5_000_000

export const PASSWORD_MIN = 8

/** Lowercase only, so a phone needs no other keyboard for them, and without the ones that look like another (i, l, o, q, v). */
const LETTERS = 'abcdefghjkmnprstuwxyz'
const GROUPS = 6
const GROUP_SIZE = 4

/** What smart punctuation makes of ' " and --. Which of the two dashes it is depends on the phone. */
const TYPED_AS: Record<string, string> = { '‘': "'", '’': "'", '“': '"', '”': '"', '–': '--', '—': '--' }

/**
 * A backup file with a password (FR-9.7). The whole backup is encrypted, the date it was made as
 * well. Outside of that is only what is needed to open it (the last three are base64url), after a
 * note for whoever opens the file in another app. The app doesn't read that note, and files from
 * before there was one don't have it.
 */
export interface ProtectedBackup {
  note: string[]
  app: typeof BACKUP_APP_ID
  protected: typeof FORMAT
  iterations: number
  salt: string
  iv: string
  content: string
}

/** The same, read from a file and ready for a password. */
export interface ProtectedContent {
  iterations: number
  salt: Uint8Array<ArrayBuffer>
  iv: Uint8Array<ArrayBuffer>
  data: Uint8Array<ArrayBuffer>
}

/** The password is wrong or the file was changed; AES-GCM can't tell which of the two. */
export class CannotOpenError extends Error {
  constructor() {
    super(t().backup.cannotOpen)
  }
}

/**
 * One keyboard types é as one character, another as an e and an accent: the same password, so
 * both have to open the file. Nothing else is changed, not even a space at the end.
 */
const normalized = (password: string) => password.normalize('NFC')

/** What is wrong with a new password that the user typed, or null. A space at either end is refused because nobody sees it. */
export function passwordProblem(password: string): string | null {
  const m = t().backup
  if (password !== password.trim()) return m.passwordSpaces
  return [...normalized(password)].length < PASSWORD_MIN ? m.passwordShort(PASSWORD_MIN) : null
}

/** Whether this is nothing but what smart punctuation has put in the place of plain characters. */
export const isSmartPunctuation = (text: string | null): boolean => !!text && [...text].every((character) => character in TYPED_AS)

/**
 * What is typed for a new password, with the plain characters back that smart punctuation has
 * changed. A password field has no smart punctuation, so typed there the same password would not
 * open the file. Both texts go up to the caret, where `after` ends with what was typed. What was
 * there before stays as it is: a password that was pasted is kept somewhere else just like that.
 */
export function plainTyping(before: string, after: string): string {
  let same = 0
  while (same < after.length && after[same] === before[same]) same++
  return after.slice(0, same) + [...after.slice(same)].map((character) => TYPED_AS[character] ?? character).join('')
}

/**
 * A random password: 24 letters from 21, which is about 105 bits. The dashes between the groups
 * are part of it. Like any other password it is kept nowhere.
 */
export function strongPassword(): string {
  // The bytes above this don't divide evenly over the letters: some would come up more often.
  const limit = 256 - (256 % LETTERS.length)
  let letters = ''
  while (letters.length < GROUPS * GROUP_SIZE) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1))
    if (byte < limit) letters += LETTERS[byte % LETTERS.length]
  }
  return Array.from({ length: GROUPS }, (_, i) => letters.slice(i * GROUP_SIZE, (i + 1) * GROUP_SIZE)).join('-')
}

async function keyFrom(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number, use: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
  const typed = await crypto.subtle.importKey('raw', new TextEncoder().encode(normalized(password)), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, typed, { name: 'AES-GCM', length: 256 }, false, [use])
}

/** Encrypts a backup. The password itself is kept nowhere: without it the file is lost. */
export async function protectBackup(file: BackupFile, password: string): Promise<ProtectedBackup> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await keyFrom(password, salt, ITERATIONS, 'encrypt')
  const content = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(file)))
  const note = allMessages().map((m) => m.backup.noteInFile)
  return { note, app: BACKUP_APP_ID, protected: FORMAT, iterations: ITERATIONS, salt: toBase64Url(salt), iv: toBase64Url(iv), content: toBase64Url(content) }
}

function bytesOf(text: unknown): Uint8Array<ArrayBuffer> | null {
  try {
    return typeof text === 'string' && text ? fromBase64Url(text) : null
  } catch {
    return null
  }
}

export type ProtectedCheck = { ok: true; content: ProtectedContent } | { ok: false; error: string }

/**
 * Whether a parsed file is a protected backup that a password can open. Undefined for every other
 * file: those are for `checkBackup`. The iterations are limited here, before any work is done.
 */
export function checkProtected(json: unknown): ProtectedCheck | undefined {
  if (!isObject(json) || json.app !== BACKUP_APP_ID || !('protected' in json)) return undefined
  if (typeof json.protected === 'number' && json.protected > FORMAT) return { ok: false, error: t().backup.newerVersion }
  const iterations = json.iterations as number
  const [salt, iv, data] = [json.salt, json.iv, json.content].map(bytesOf)
  const possible = Number.isInteger(iterations) && iterations > 0 && iterations <= MAX_ITERATIONS
  if (json.protected !== FORMAT || !possible || !salt || !iv || !data) return { ok: false, error: t().backup.damaged }
  return { ok: true, content: { iterations, salt, iv, data } }
}

/** What is inside, still unchecked. Rejects with a CannotOpenError for another password or a changed file. */
export async function openProtected({ iterations, salt, iv, data }: ProtectedContent, password: string): Promise<unknown> {
  const key = await keyFrom(password, salt, iterations, 'decrypt')
  const opened = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data).catch(() => {
    throw new CannotOpenError()
  })
  return JSON.parse(new TextDecoder().decode(opened))
}
