import { useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router'

/** State for a link that opens a screen at its top, also when that screen is open already. */
export const FROM_TOP = { fromTop: true } as const

/** How long a screen may take to get its content. After that, what changes on it no longer moves the page. */
const LOADING_LIMIT_MS = 5_000
const STORAGE_KEY = 'mt-scroll'
/** How many places are stored. A browser doesn't keep more steps than this either. */
const MOST_STORED = 100

/** From before a reload. An iPhone also reloads an app that was in the background for a while. */
function storedPlaces(): [key: string, place: number][] {
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '[]')
  } catch {
    return []
  }
}

/** How far down each screen in the history is, by the key of its entry. */
const places = new Map(storedPlaces())
/** The screen that is on the page. None yet after a start, which begins at the top by itself. Kept here, because another language makes every screen anew, and this hook with it. */
let shown: string | undefined

function storePlaces() {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...places].slice(-MOST_STORED)))
  } catch {
    /* Blocked or full: then they are gone after a reload. */
  }
}

/**
 * Where a screen starts (PRD §5). Going back puts it where it was left, and everything that is opened
 * starts at the top. A filter, a tab, a sheet or another language on the same screen moves nothing.
 *
 * The browser's own way to go back to a place is off. It tries that only once, before the data of the
 * screen is there, and the question about unsaved changes (`SaveBar`), for which the router takes a step
 * back in the history and then undoes it, makes it mix up the two screens.
 */
export function useKeptScroll(): void {
  const { key, pathname, state } = useLocation()
  const goesBack = useNavigationType() === 'POP'
  const isNew = useRef(true)

  useLayoutEffect(() => {
    window.history.scrollRestoration = 'manual'
    const before = shown
    shown = pathname
    const isOther = before !== undefined && before !== pathname
    /** The same screen was made anew, so it has to get its content again. */
    const isAgain = isNew.current && before === pathname
    isNew.current = false
    const place = isAgain || (before !== undefined && goesBack) ? (places.get(key) ?? 0) : null

    if (place !== null) window.scrollTo(0, place)
    else {
      if (isOther || (state as Partial<typeof FROM_TOP> | null)?.fromTop) window.scrollTo(0, 0)
      places.set(key, window.scrollY)
    }
    storePlaces()

    const left = new AbortController()
    const options = { passive: true, signal: left.signal }
    /** The place to go to, for as long as the screen may still be getting its content. */
    let waitsFor = isOther || isAgain ? place : null
    window.addEventListener(
      'scroll',
      () => {
        // The page isn't as long yet as it was, so where it is now says nothing.
        if (waitsFor !== null && document.documentElement.scrollHeight - window.innerHeight < waitsFor) return
        places.set(key, window.scrollY)
      },
      options,
    )
    if (waitsFor) {
      const observer = new ResizeObserver(() => window.scrollTo(0, waitsFor!))
      observer.observe(document.documentElement)
      const stop = () => {
        observer.disconnect()
        waitsFor = null
      }
      const timer = setTimeout(stop, LOADING_LIMIT_MS)
      // Whoever moves the page is not pulled back. A touch alone doesn't count: it may be a second tap on "Kembali".
      for (const type of ['touchmove', 'wheel', 'keydown']) window.addEventListener(type, stop, options)
      left.signal.addEventListener('abort', () => {
        clearTimeout(timer)
        stop()
      })
    }
    return () => left.abort()
  }, [key, pathname, state, goesBack])
}
