import { CalendarClock, X } from 'lucide-react'
import { Link } from 'react-router'
import { dismissPaydayPrompt } from '../../db/payday'
import { useSettings } from '../../db/settings'

/**
 * One-time Beranda prompt for people who finished onboarding before it asked for
 * the payday (or restored an old backup). Gone once the payday is saved or closed.
 */
export function PaydayBanner() {
  const settings = useSettings()
  if (!settings || !settings.onboarded || settings.paydayPromptDone) return null

  return (
    <section className="flex items-start gap-3 rounded-xl border border-border bg-surface p-4">
      <CalendarClock className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden="true" />
      <div className="flex-1">
        <p className="font-semibold">Kapan kamu gajian?</p>
        <p className="text-sm text-text-muted">Atur supaya Riwayat, Statistik, dan Budget dihitung dari gajian ke gajian, bukan tanggal 1.</p>
        <Link to="/lainnya/pengaturan" className="mt-2 inline-flex min-h-11 items-center rounded-full bg-primary px-4 text-sm font-semibold text-on-primary">
          Atur tanggal gajian
        </Link>
      </div>
      <button type="button" aria-label="Tutup, pakai bulan kalender" onClick={() => void dismissPaydayPrompt()} className="-mt-2 -mr-2 grid size-11 place-items-center rounded-full">
        <X className="size-5" aria-hidden="true" />
      </button>
    </section>
  )
}
