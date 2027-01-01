import { ChartNoAxesColumn, Ellipsis, History, House, Plus, type LucideIcon } from 'lucide-react'
import { NavLink } from 'react-router'
import { FROM_TOP } from '../hooks/useKeptScroll'
import { useT } from '../i18n/useT'
import { Spinner } from './Spinner'
import { usePendingPath } from './usePendingPath'

type Tab = { to: string; label: 'home' | 'history' | 'stats' | 'more'; icon: LucideIcon }

// Fixed order per PRD §5 — the mockup variant with a "Dompet" tab is not used.
const LEFT_TABS: Tab[] = [
  { to: '/', label: 'home', icon: House },
  { to: '/riwayat', label: 'history', icon: History },
]
const RIGHT_TABS: Tab[] = [
  { to: '/statistik', label: 'stats', icon: ChartNoAxesColumn },
  { to: '/lainnya', label: 'more', icon: Ellipsis },
]

function TabLink({ to, label, icon: Icon }: Tab) {
  const t = useT()
  // Statistik is loaded on its first open; its icon turns while that takes a moment.
  const pending = usePendingPath(to)
  return (
    <NavLink
      to={to}
      state={FROM_TOP}
      aria-busy={pending || undefined}
      end={to === '/'}
      className={({ isActive }) =>
        // The active tab sits on its own pill (shape, not colour alone, marks it).
        `flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-[11px] ${
          isActive ? 'bg-text/[0.07] font-semibold text-accent dark:bg-text/10' : 'font-medium text-text'
        }`
      }
    >
      {pending ? <Spinner className="size-[22px]" /> : <Icon className="size-[22px]" strokeWidth={1.9} aria-hidden="true" />}
      {t.nav[label]}
    </NavLink>
  )
}

/** A floating glass capsule over the content, with the "+" in the middle. */
export function BottomNav({ onAdd }: { onAdd: () => void }) {
  const t = useT()
  return (
    <nav aria-label={t.nav.main} className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-md px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      {/* glass-panel (the more opaque glass): labels must stay readable over any content scrolling beneath. */}
      <div className="glass-panel flex items-center gap-0.5 rounded-full border border-border p-1.5">
        {LEFT_TABS.map((tab) => (
          <TabLink key={tab.to} {...tab} />
        ))}
        <div className="flex flex-1 justify-center">
          <button type="button" onClick={onAdd} aria-label={t.nav.addTransaction} className="glass-ink grid size-13 place-items-center rounded-full active:opacity-90">
            <Plus className="size-6" strokeWidth={2.25} />
          </button>
        </div>
        {RIGHT_TABS.map((tab) => (
          <TabLink key={tab.to} {...tab} />
        ))}
      </div>
    </nav>
  )
}
