import { RefreshCw } from 'lucide-react'
import { AsyncButton } from '../components/AsyncButton'
import { useT } from '../i18n/useT'
import { updateServiceWorker, useNeedRefresh } from './register'

/** "Versi baru tersedia" + "Muat ulang" (FR-10.6); Dexie migrations run on the reload. */
export function UpdateBanner() {
  const needRefresh = useNeedRefresh()
  const t = useT()
  if (!needRefresh) return null
  return (
    <div role="status" className="fixed inset-x-0 top-[calc(4.5rem+env(safe-area-inset-top))] z-50 mx-auto flex max-w-md items-center gap-3 px-4">
      <div className="flex w-full items-center gap-3 glass-ink rounded-xl px-4 py-2 text-sm">
        <RefreshCw className="size-5 shrink-0" aria-hidden="true" />
        <span className="flex-1 font-medium">{t.update.available}</span>
        <AsyncButton onClick={() => updateServiceWorker(true)} spinnerClassName="size-4" className="flex min-h-11 items-center rounded-xl px-2 font-bold underline underline-offset-2">
          {t.update.reload}
        </AsyncButton>
      </div>
    </div>
  )
}
