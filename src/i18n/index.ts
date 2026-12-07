import { DEFAULT_LANG, isLang, LANG_STORAGE_KEY, localeFor, type Lang } from './lang'
import { en } from './messages/en'
import { id, type Messages } from './messages/id'

export type { Lang } from './lang'
export type { Messages } from './messages/id'

// Module-level store (like the theme and the toasts) so plain functions in lib/ and
// db/ can read the language too. React subscribes through useLang()/useT().

const MESSAGES: Record<Lang, Messages> = { id, en }

// Only in a browser: Node (unit tests) warns on any touch of its experimental localStorage.
const inBrowser = typeof window !== 'undefined'

function readLang(): Lang {
  if (!inBrowser) return DEFAULT_LANG
  try {
    const saved = window.localStorage.getItem(LANG_STORAGE_KEY)
    return isLang(saved) ? saved : DEFAULT_LANG
  } catch {
    // Storage blocked (private mode): the default.
    return DEFAULT_LANG
  }
}

let current: Lang = readLang()
const listeners = new Set<() => void>()

export function getLang(): Lang {
  return current
}

/** The current language's Intl locale, e.g. "id-ID". */
export function getLocale(): string {
  return localeFor(current)
}

/** Messages of the current language, for code outside React. */
export function t(): Messages {
  return MESSAGES[current]
}

export function messagesFor(lang: Lang): Messages {
  return MESSAGES[lang]
}

/** Every language's messages, e.g. to recognise a default name stored in any of them. */
export function allMessages(): Messages[] {
  return Object.values(MESSAGES)
}

/** Switches the language and remembers it on this device. Only the store; see applyLanguage for the side effects. */
export function setLang(lang: Lang): void {
  if (!isLang(lang)) return
  current = lang
  if (inBrowser) {
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, lang)
    } catch {
      // Storage blocked: the language still applies for this session.
    }
    document.documentElement.lang = lang
  }
  listeners.forEach((notify) => notify())
}

// Another tab switched the language: follow it (the storage event never fires in the tab that wrote).
if (inBrowser) {
  window.addEventListener('storage', (e) => {
    if (e.key !== LANG_STORAGE_KEY || !isLang(e.newValue) || e.newValue === current) return
    current = e.newValue
    document.documentElement.lang = current
    listeners.forEach((notify) => notify())
  })
}

export function subscribeLang(notify: () => void): () => void {
  listeners.add(notify)
  return () => listeners.delete(notify)
}
