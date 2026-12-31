import { createPortal } from 'react-dom'
import { AppLogo } from '../../components/AppLogo'
import { useT } from '../../i18n/useT'

/** What the app switcher shows of an app with a PIN. It is there all the time; components/lockState.ts says when it can be seen. */
export function Cover() {
  const t = useT()
  return createPortal(
    <div id="cover" aria-hidden="true">
      <AppLogo className="size-14" />
      <p className="label-caps">Money Tracker</p>
      <p className="text-sm text-text-muted">{t.lock.tapToGoOn}</p>
    </div>,
    document.body,
  )
}
