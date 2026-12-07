/**
 * Display languages. The language is a device preference (like the theme): it lives in
 * localStorage, not in Dexie, so it is known synchronously before the first paint and
 * does not travel with a backup. Indonesian is the default (PRD: UI in Bahasa Indonesia).
 */
export type Lang = 'id' | 'en'

export const DEFAULT_LANG: Lang = 'id'

/** localStorage key. The inline script in index.html reads it too; keep them in sync. */
export const LANG_STORAGE_KEY = 'mt-lang'

/**
 * Every selectable language, named in its own language so anyone can find theirs
 * whatever language the screen is currently in. `locale` drives Intl (dates, numbers).
 */
export const LANGS: readonly { code: Lang; nativeName: string; short: string; locale: string }[] = [
  { code: 'id', nativeName: 'Bahasa Indonesia', short: 'ID', locale: 'id-ID' },
  { code: 'en', nativeName: 'English', short: 'EN', locale: 'en-GB' },
]

export function isLang(value: unknown): value is Lang {
  return LANGS.some((l) => l.code === value)
}

export function localeFor(lang: Lang): string {
  return LANGS.find((l) => l.code === lang)?.locale ?? 'id-ID'
}
