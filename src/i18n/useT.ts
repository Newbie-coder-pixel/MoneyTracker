import { useSyncExternalStore } from 'react'
import { getLang, messagesFor, subscribeLang, type Lang, type Messages } from './index'

export function useLang(): Lang {
  return useSyncExternalStore(subscribeLang, getLang)
}

/** The current language's messages; the component re-renders when the language changes. */
export function useT(): Messages {
  return messagesFor(useLang())
}
