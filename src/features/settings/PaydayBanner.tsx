import { CalendarClock, X } from 'lucide-react'
import { Link } from 'react-router'
import { dismissPaydayPrompt } from '../../db/payday'
import { useSettings } from '../../db/settings'
import { useT } from '../../i18n/useT'

/**
 * One-time Beranda prompt for people who finished onboarding before it asked for
 * the payday (or restored an old backup). Gone once the payday is saved or closed.
 */
export function PaydayBanner() {
  const settings = useSettings()
  const m = useT().payday
  if (!settings || !settings.onboarded || settings.paydayPromptDone) return null

  return (
    <section className="flex items-start gap-3 rounded-xl border border-border bg-surface p-4">
      <CalendarClock className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden="true" />
      <div className="flex-1">
        <p className="font-semibold">{m.bannerTitle}</p>
        <p className="text-sm text-text-muted">{m.bannerHint}</p>
        <Link to="/lainnya/pengaturan" className="mt-2 inline-flex min-h-11 items-center rounded-full bg-primary px-4 text-sm font-semibold text-on-primary">
          {m.bannerButton}
        </Link>
      </div>
      <button type="button" aria-label={m.bannerDismiss} onClick={() => void dismissPaydayPrompt()} className="-mt-2 -mr-2 grid size-11 place-items-center rounded-full">
        <X className="size-5" aria-hidden="true" />
      </button>
    </section>
  )
}
