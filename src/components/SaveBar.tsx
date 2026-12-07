import { Check, LogOut, Undo2 } from 'lucide-react'
import { useBlocker } from 'react-router'
import { t as messages } from '../i18n'
import { useT } from '../i18n/useT'
import { AsyncButton } from './AsyncButton'
import { Sheet } from './Sheet'
import { Spinner } from './Spinner'
import { showToast } from './toast'
import { useAsyncAction } from './useAsyncAction'
import { shouldGuardLeave } from './unsavedGuard'

type Props = {
  /** The screen differs from what is stored. */
  dirty: boolean
  /** Stores the changes; should clear the draft so `dirty` turns false. Throwing keeps the draft. */
  onSave: () => Promise<void>
  /** Drops the draft and shows the stored values again. */
  onDiscard: () => void
}

/**
 * The "Simpan perubahan" bar for screens whose settings are edited in place. Nothing
 * there is stored until it is tapped. It slides up once something differs from what
 * is stored, and leaving the screen before saving asks first (save, leave anyway or
 * stay). One per screen: the router supports a single blocker at a time.
 */
export function SaveBar({ dirty, onSave, onDiscard }: Props) {
  const { busy, showSpinner, run } = useAsyncAction()
  const t = useT()
  const blocker = useBlocker(({ currentLocation, nextLocation }) => shouldGuardLeave(dirty, currentLocation, nextLocation))
  const visible = dirty || busy

  /** true when stored; a failure is shown and the draft stays for another try. */
  const save = async (): Promise<boolean> => {
    try {
      await onSave()
      return true
    } catch (e) {
      showToast(e instanceof Error && e.message ? e.message : messages().common.saveFailed, { tone: 'danger', duration: 5000 })
      return false
    }
  }

  return (
    <>
      {/* Room to scroll the last setting above the bar. */}
      {visible && <div aria-hidden="true" className="h-20" />}
      {visible && (
        <div
          role="region"
          aria-label={t.common.unsavedChanges}
          className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-md px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] motion-safe:animate-[sheet-up_200ms_ease-out]"
        >
          <div className="glass-panel flex items-center gap-1.5 rounded-full border border-border p-1.5">
            <button
              type="button"
              onClick={onDiscard}
              disabled={busy}
              className="flex min-h-12 items-center gap-1.5 rounded-full px-4 text-sm font-semibold text-text-muted disabled:opacity-50"
            >
              <Undo2 className="size-4" aria-hidden="true" /> {t.common.discard}
            </button>
            <button
              type="button"
              aria-busy={busy || undefined}
              onClick={() => void run(save)}
              className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-full bg-primary px-4 font-semibold text-on-primary"
            >
              {showSpinner ? <Spinner /> : <Check className="size-5" aria-hidden="true" />}
              {t.common.saveChanges}
            </button>
          </div>
        </div>
      )}

      <Sheet open={blocker.state === 'blocked'} onClose={() => blocker.reset?.()} title={t.common.leaveTitle} subtitle={t.common.leaveHint}>
        <div className="space-y-2">
          <AsyncButton
            icon={<Check className="size-5" aria-hidden="true" />}
            onClick={async () => {
              if (!(await save())) return
              // A language change remounts the screen, which drops this blocker; then stay put.
              try {
                blocker.proceed?.()
              } catch {
                /* blocker gone */
              }
            }}
            className="flex min-h-13 w-full items-center justify-center gap-2 rounded-full bg-primary font-semibold text-on-primary"
          >
            {t.common.saveAndLeave}
          </AsyncButton>
          <button
            type="button"
            onClick={() => blocker.proceed?.()}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-expense/30 font-semibold text-expense"
          >
            <LogOut className="size-5" aria-hidden="true" /> {t.common.leaveWithoutSaving}
          </button>
          <button type="button" onClick={() => blocker.reset?.()} className="min-h-12 w-full rounded-full font-semibold text-text-muted">
            {t.common.stay}
          </button>
        </div>
      </Sheet>
    </>
  )
}
