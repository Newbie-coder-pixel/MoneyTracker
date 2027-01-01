import { Lock } from 'lucide-react'
import { useId, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { AppLogo } from '../../components/AppLogo'
import { unlock } from '../../components/lockState'
import { markShort } from '../../components/markShort'
import type { Settings } from '../../db/types'
import { useT } from '../../i18n/useT'
import { PinOrFaceId } from './PinEntry'

/** Asked twice, some browsers close a dialog although it refuses, and the next Escape would then go to a sheet underneath. */
function keepEscapeOut(e: KeyboardEvent) {
  if (e.key === 'Escape') e.preventDefault()
}

/** An iPhone goes back a screen on a swipe from the side, and shows a picture of that screen meanwhile. */
const EDGE_PX = 24
function keepSwipesOut(e: TouchEvent) {
  const x = e.touches[0].clientX
  if (x < EDGE_PX || x > window.innerWidth - EDGE_PX) e.preventDefault()
}

/**
 * The lock over whatever is open (FR-10.2). It is a modal dialog, because only the last one of those
 * is above every sheet and dropdown, and the browser then keeps the focus and screen readers in it.
 */
export function PinLockScreen({ settings }: { settings: Settings }) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const t = useT()

  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    dialog.focus()
    const stopMarking = markShort(dialog)
    dialog.addEventListener('touchstart', keepSwipesOut, { passive: false })
    window.addEventListener('keydown', keepEscapeOut, true)
    return () => {
      stopMarking()
      dialog.removeEventListener('touchstart', keepSwipesOut)
      window.removeEventListener('keydown', keepEscapeOut, true)
      dialog.close()
    }
  }, [])

  return createPortal(
    <dialog
      ref={ref}
      id="lock"
      tabIndex={-1}
      aria-labelledby={titleId}
      onCancel={(e) => e.preventDefault()}
      // The back button of a phone can do the same as Escape.
      onClose={() => ref.current?.isConnected && !ref.current.open && ref.current.showModal()}
      className="m-0 h-full max-h-none w-full max-w-none overflow-y-auto border-0 bg-bg p-0 text-text outline-none backdrop:bg-bg"
    >
      <main className="mx-auto flex min-h-full max-w-md flex-col items-center justify-center gap-8 px-6 py-10">
        <div className="flex flex-col items-center gap-3 text-center">
          <AppLogo className="size-14" />
          <p className="label-caps">Money Tracker</p>
          <h1 id={titleId} className="flex items-center gap-2 text-2xl font-bold">
            <Lock className="size-5" strokeWidth={1.75} aria-hidden="true" /> {t.lock.enterPin}
          </h1>
        </div>
        <PinOrFaceId settings={settings} onRight={unlock} />
      </main>
    </dialog>,
    document.body,
  )
}
