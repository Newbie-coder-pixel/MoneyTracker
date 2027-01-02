import { X } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { useT } from '../i18n/useT'
import { useLockState } from './lockState'
import { markShort } from './markShort'

type SheetProps = {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  /** The content draws its own header and close button; the title stays for screen readers. */
  bareHeader?: boolean
  children: ReactNode
}

/** Bottom sheet built on <dialog> so focus trapping, Esc and inert background come from the browser. */
export function Sheet({ open, onClose, title, subtitle, bareHeader = false, children }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null)
  /** Where the page was when the sheet opened. An iPhone moves it to show a field above its keyboard, and doesn't put it back. */
  const pageAt = useRef(0)
  const titleId = useId()
  const locked = useLockState() === 'locked'
  const t = useT()

  useEffect(() => {
    const dialog = ref.current
    // Opened now it would be above the PIN screen, so it waits. One that is open already stays open underneath.
    if (!dialog || !open || dialog.open || locked) return
    pageAt.current = window.scrollY
    dialog.showModal()
    // WebKit puts it back where it was scrolled to the last time.
    dialog.scrollTop = 0
  }, [open, locked])

  // Before the page goes to its place on another screen (`useKeptScroll`), when it closes because of a jump to that one.
  useLayoutEffect(() => {
    const dialog = ref.current
    if (!dialog || open || !dialog.open) return
    dialog.close()
    window.scrollTo(0, pageAt.current)
  }, [open])

  useEffect(() => markShort(ref.current!), [])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      // Esc fires "cancel"; route it through onClose so URL state stays the source of truth.
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose() // backdrop click
      }}
      className="mx-auto mt-auto mb-0 max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-xl glass-panel border border-b-0 border-border p-0 text-text backdrop:bg-scrim open:motion-safe:animate-[sheet-up_200ms_ease-out]"
    >
      <div className="px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className={`mx-auto h-1 w-10 rounded-full bg-border ${bareHeader ? 'mb-2' : 'mb-4'}`} aria-hidden="true" />
        {bareHeader ? (
          <h2 id={titleId} className="sr-only">
            {title}
          </h2>
        ) : (
          <div className="mb-3 flex items-center gap-3">
            <div className="flex-1">
              <h2 id={titleId} className="text-lg font-bold">
                {title}
              </h2>
              {subtitle && <p className="text-sm text-text-muted">{subtitle}</p>}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t.common.close}
              className="grid size-11 place-items-center rounded-full border border-border active:bg-surface-muted"
            >
              <X className="size-5" />
            </button>
          </div>
        )}
        {children}
      </div>
    </dialog>
  )
}
