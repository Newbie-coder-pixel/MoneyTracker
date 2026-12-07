/**
 * Navigation state for leaving a screen on purpose although it has unsaved changes
 * (e.g. "Hapus semua data" sends you home): the save bar's guard lets it through.
 */
export const SKIP_UNSAVED_GUARD = { skipUnsavedGuard: true } as const

type Place = { pathname: string; state?: unknown }

/**
 * Whether leaving `current` for `next` should first ask about unsaved changes.
 * Only a change of screen counts: search-param changes on the same screen (opening
 * the transaction sheet with ?add=, switching a tab) keep the screen and its draft.
 */
export function shouldGuardLeave(dirty: boolean, current: Place, next: Place): boolean {
  if (!dirty || current.pathname === next.pathname) return false
  const state = next.state as { skipUnsavedGuard?: boolean } | null | undefined
  return !state?.skipUnsavedGuard
}
