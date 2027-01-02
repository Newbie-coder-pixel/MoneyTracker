import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router'

/**
 * State for a link from a screen to a form or detail screen that belongs to it. It marks that
 * the parent is right below in the history, and is kept with the entry, also after a reload.
 */
export const FROM_PARENT = { fromParent: true } as const

/**
 * Goes to another screen after saving or deleting. That is not immediate. The promise settles once
 * this screen is gone, so a button that awaits it ignores a second tap until then, instead of
 * saving and leaving once more.
 */
export function useLeave(): (go: () => unknown) => Promise<void> {
  const onGone = useRef<() => void>(undefined)
  useEffect(() => () => onGone.current?.(), [])
  return (go) =>
    new Promise((resolve) => {
      onGone.current = resolve
      go()
    })
}

/**
 * Leaves a form or detail screen for its parent after saving or deleting. A parent that is right
 * below is gone back to: adding it again would make "Kembali" need two presses. Otherwise (the
 * screen was opened directly, or from somewhere else) the parent takes this screen's place.
 */
export function useBackTo(parent: string): () => Promise<void> {
  const navigate = useNavigate()
  const { state } = useLocation()
  const leave = useLeave()
  return () => leave(() => ((state as Partial<typeof FROM_PARENT> | null)?.fromParent ? navigate(-1) : navigate(parent, { replace: true })))
}

/**
 * "Kembali" in the header. A screen that was opened directly (typed address, notification, new
 * tab), or that replaced such a screen, has nothing of the app below it: then it goes to Lainnya,
 * so it never leaves the app. React Router numbers its history entries from 0 in `state.idx`.
 */
export function useBack(): () => void {
  const navigate = useNavigate()
  return () => {
    const { idx = 0 } = (window.history.state ?? {}) as { idx?: number }
    if (idx > 0) navigate(-1)
    else navigate('/lainnya', { replace: true })
  }
}
