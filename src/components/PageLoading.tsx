import { useEffect } from 'react'
import { useT } from '../i18n/useT'
import { beginProgress } from './progress'
import { Spinner } from './Spinner'
import { useDelayed } from './useDelayed'

/**
 * Stands in for a screen's content while its data loads. The top line runs as long as
 * it is mounted; the spinner only appears if the wait is long enough to notice.
 */
export function PageLoading() {
  const shown = useDelayed(true)
  const t = useT()
  useEffect(() => beginProgress(), [])
  return (
    <div role="status" aria-busy="true" className="flex min-h-[50dvh] items-center justify-center">
      {shown ? (
        <span className="flex flex-col items-center gap-3 text-sm text-text-muted">
          <Spinner className="size-7 text-text" />
          {t.common.loading}
        </span>
      ) : (
        <span className="sr-only">{t.common.loading}</span>
      )}
    </div>
  )
}
