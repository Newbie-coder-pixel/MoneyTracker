import { ChartNoAxesColumn, Ellipsis, History, House, Plus, type LucideIcon } from 'lucide-react'
import { NavLink } from 'react-router'

type Tab = { to: string; label: string; icon: LucideIcon }

// Fixed order per PRD §5 — the mockup variant with a "Dompet" tab is not used.
const LEFT_TABS: Tab[] = [
  { to: '/', label: 'Beranda', icon: House },
  { to: '/riwayat', label: 'Riwayat', icon: History },
]
const RIGHT_TABS: Tab[] = [
  { to: '/statistik', label: 'Statistik', icon: ChartNoAxesColumn },
  { to: '/lainnya', label: 'Lainnya', icon: Ellipsis },
]

function TabLink({ to, label, icon: Icon }: Tab) {
  return (
    <NavLink
      to={to}
      end={to === '/'}
      className={({ isActive }) =>
        // The active tab sits on its own pill (shape, not colour alone, marks it).
        `flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-[11px] ${
          isActive ? 'bg-text/[0.07] font-semibold text-accent dark:bg-text/10' : 'font-medium text-text'
        }`
      }
    >
      <Icon className="size-[22px]" strokeWidth={1.9} aria-hidden="true" />
      {label}
    </NavLink>
  )
}

/** A floating glass capsule over the content, with the "+" in the middle. */
export function BottomNav({ onAdd }: { onAdd: () => void }) {
  return (
    <nav aria-label="Navigasi utama" className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-md px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      {/* glass-panel (the more opaque glass): labels must stay readable over any content scrolling beneath. */}
      <div className="glass-panel flex items-center gap-0.5 rounded-full border border-border p-1.5">
        {LEFT_TABS.map((tab) => (
          <TabLink key={tab.to} {...tab} />
        ))}
        <div className="flex flex-1 justify-center">
          <button type="button" onClick={onAdd} aria-label="Tambah transaksi" className="glass-ink grid size-13 place-items-center rounded-full active:opacity-90">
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
