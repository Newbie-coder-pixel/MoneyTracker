import { Download, Share, SquarePlus, X } from 'lucide-react'
import { setSetting, useSettings } from '../db/settings'
import { rich } from '../i18n/rich'
import { useT } from '../i18n/useT'
import { isIOS, isStandalone, promptInstall, useCanPromptInstall } from './install-prompt'

/** "Pasang ke layar utama" (PRD §5.3 step 4): Android gets the install prompt, iPhone gets instructions. */
export function InstallBanner() {
  const settings = useSettings()
  const canPrompt = useCanPromptInstall()
  const t = useT()
  if (!settings || settings.installHintDismissed || isStandalone()) return null
  const ios = isIOS()
  if (!ios && !canPrompt) return null

  const dismiss = () => void setSetting('installHintDismissed', true)

  return (
    <section className="flex items-start gap-3 rounded-xl border border-border bg-surface-muted p-4">
      <Download className="mt-0.5 size-6 shrink-0 text-accent" aria-hidden="true" />
      <div className="flex-1 text-sm">
        <p className="font-semibold">{t.install.title}</p>
        {ios ? (
          <p className="mt-1 text-text-muted">
            {rich(t.install.iosHint, {
              share: <Share className="inline size-4 align-text-bottom" aria-label={t.install.share} />,
              add: (
                <b className="text-text">
                  {t.install.addToHome} <SquarePlus className="inline size-4 align-text-bottom" aria-hidden="true" />
                </b>
              ),
            })}
          </p>
        ) : (
          <>
            <p className="mt-1 text-text-muted">{t.install.androidHint}</p>
            <button
              type="button"
              onClick={() => void promptInstall().then((ok) => ok && dismiss())}
              className="mt-2 min-h-11 rounded-full bg-primary px-4 font-semibold text-on-primary"
            >
              {t.install.button}
            </button>
          </>
        )}
      </div>
      <button type="button" onClick={dismiss} aria-label={t.common.close} className="-mt-2 -mr-2 grid size-11 place-items-center rounded-full">
        <X className="size-5" aria-hidden="true" />
      </button>
    </section>
  )
}
