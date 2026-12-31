import { TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { AsyncButton } from '../../components/AsyncButton'
import { ConfirmWord } from '../../components/ConfirmWord'
import { ErrorNote } from '../../components/ErrorNote'
import { HintedRadios } from '../../components/HintedRadios'
import { showToast } from '../../components/toast'
import { SKIP_UNSAVED_GUARD } from '../../components/unsavedGuard'
import { WarningNote } from '../../components/WarningNote'
import { deleteAllData } from '../../db/restore'
import { useT } from '../../i18n/useT'
import { afterRestore } from '../backup/afterRestore'
import { forgetPassword } from '../backup/newPassword'
import { failureText } from '../backup/texts'

/**
 * "Zona berbahaya" (FR-10.3): deletes everything once the word is typed and the user has said
 * what happens to the earlier versions. Those can be restored without a PIN, so neither answer
 * is chosen beforehand.
 */
export function DeleteAllData() {
  const [open, setOpen] = useState(false)
  const [snapshotsToo, setSnapshotsToo] = useState<boolean | null>(null)
  const [typed, setTyped] = useState('')
  const [error, setError] = useState<string | null>(null)
  const navigate = useNavigate()
  const t = useT()
  const m = t.settings

  const close = () => {
    setOpen(false)
    setSnapshotsToo(null)
    setTyped('')
    setError(null)
  }

  const deleteAll = async () => {
    if (snapshotsToo === null) return
    setError(null)
    try {
      await deleteAllData({ snapshotsToo })
    } catch (e) {
      return setError(failureText(e))
    }
    forgetPassword()
    await afterRestore()
    showToast(m.allDeleted)
    // Everything is gone, so unsaved edits on this screen don't matter any more.
    navigate('/', { replace: true, state: SKIP_UNSAVED_GUARD })
  }

  return (
    <section className="space-y-3 rounded-xl border border-expense/30 bg-surface p-4">
      <h2 className="flex items-center gap-2 font-semibold text-expense">
        <TriangleAlert className="size-5" aria-hidden="true" /> {m.danger}
      </h2>
      <p className="text-sm text-text-muted">{m.dangerHint}</p>
      {!open && (
        <button type="button" onClick={() => setOpen(true)} className="min-h-12 w-full rounded-full border border-expense/30 font-semibold text-expense">
          {m.deleteAllData}
        </button>
      )}
      {open && (
        <>
          <HintedRadios
            legend={m.versionsQuestion}
            value={snapshotsToo}
            onChange={setSnapshotsToo}
            options={[
              [true, m.versionsDelete, m.versionsDeleteHint],
              [false, m.versionsKeep, m.versionsKeepHint],
            ]}
          />
          {snapshotsToo === false && <WarningNote>{m.versionsKeepWarning}</WarningNote>}
          <ConfirmWord text={m.typeToConfirm} word={m.confirmWord} value={typed} onChange={setTyped} />
          {error && <ErrorNote>{error}</ErrorNote>}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={close} className="min-h-12 rounded-full border border-border font-semibold">
              {t.common.cancel}
            </button>
            <AsyncButton
              disabled={snapshotsToo === null || typed.trim() !== m.confirmWord}
              onClick={deleteAll}
              className="flex min-h-12 items-center justify-center gap-2 rounded-full bg-expense font-semibold text-on-expense disabled:opacity-40"
            >
              {m.deleteAll}
            </AsyncButton>
          </div>
        </>
      )}
    </section>
  )
}
