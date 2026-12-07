import { lazy, Suspense } from 'react'
import { createBrowserRouter } from 'react-router'
import { HomePage } from '../features/home/HomePage'
import { MorePage } from '../features/more/MorePage'
import { HistoryPage } from '../features/transactions/HistoryPage'
import { useT } from '../i18n/useT'
import { RootLayout } from './RootLayout'
import { SubPageLayout } from './SubPageLayout'
import { TabLayout } from './TabLayout'

// Recharts is heavy; load Statistik on demand to keep the initial bundle small (PRD §7.1).
const StatsPage = lazy(() => import('../features/stats/StatsPage'))

// Screens under Lainnya are opened rarely, so they are split out of the startup bundle
// (PageSpeed "unused JavaScript"). The router's `lazy` keeps the current screen up until
// the chunk is in, so there is no blank flash, and they are fetched after the first tap,
// so in practice they are already loaded (and precached by the service worker) by the
// time someone taps them. The four tabs stay in the main bundle: switching must be instant.
const pages = {
  reminders: () => import('../features/reminders/RemindersPage').then((m) => ({ Component: m.RemindersPage })),
  budget: () => import('../features/budgets/BudgetPage').then((m) => ({ Component: m.BudgetPage })),
  recurring: () => import('../features/recurring/RecurringPage').then((m) => ({ Component: m.RecurringPage })),
  recurringForm: () => import('../features/recurring/RecurringFormPage').then((m) => ({ Component: m.RecurringFormPage })),
  wallets: () => import('../features/wallets/WalletsPage').then((m) => ({ Component: m.WalletsPage })),
  walletForm: () => import('../features/wallets/WalletFormPage').then((m) => ({ Component: m.WalletFormPage })),
  walletDetail: () => import('../features/wallets/WalletDetailPage').then((m) => ({ Component: m.WalletDetailPage })),
  categories: () => import('../features/categories/CategoriesPage').then((m) => ({ Component: m.CategoriesPage })),
  backup: () => import('../features/backup/BackupPage').then((m) => ({ Component: m.BackupPage })),
  settings: () => import('../features/settings/SettingsPage').then((m) => ({ Component: m.SettingsPage })),
}

function prefetchPages() {
  for (const load of Object.values(pages)) void load().catch(() => {})
  void import('../features/stats/StatsPage').catch(() => {})
}
// On the first touch rather than on load: by then startup is done, and a fetch during
// load would only be counted as "unused JavaScript" again.
if (typeof window !== 'undefined') {
  const idle = window.requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 300))
  const start = () => {
    window.removeEventListener('pointerdown', start)
    window.removeEventListener('keydown', start)
    idle(prefetchPages)
  }
  window.addEventListener('pointerdown', start)
  window.addEventListener('keydown', start)
}

export const router = createBrowserRouter([
  {
    element: <RootLayout />,
    // Opening a Lainnya screen directly (reload, deep link) waits a moment for its chunk.
    HydrateFallback: () => null,
    children: [
      {
        element: <TabLayout />,
        children: [
          { path: '/', element: <HomePage /> },
          { path: '/riwayat', element: <HistoryPage /> },
          {
            path: '/statistik',
            element: (
              <Suspense fallback={null}>
                <StatsPage />
              </Suspense>
            ),
          },
          { path: '/lainnya', element: <MorePage /> },
        ],
      },
      {
        // Opened from Lainnya: back arrow, no bottom nav.
        element: <SubPageLayout />,
        children: [
          { path: '/pengingat', lazy: pages.reminders },
          { path: '/lainnya/budget', lazy: pages.budget },
          { path: '/lainnya/rutin', lazy: pages.recurring },
          { path: '/lainnya/rutin/baru', lazy: pages.recurringForm },
          { path: '/lainnya/rutin/:id', lazy: pages.recurringForm },
          { path: '/lainnya/dompet', lazy: pages.wallets },
          { path: '/lainnya/dompet/baru', lazy: pages.walletForm },
          { path: '/lainnya/dompet/:id', lazy: pages.walletDetail },
          { path: '/lainnya/dompet/:id/ubah', lazy: pages.walletForm },
          { path: '/lainnya/kategori', lazy: pages.categories },
          { path: '/lainnya/backup', lazy: pages.backup },
          { path: '/lainnya/pengaturan', lazy: pages.settings },
        ],
      },
      { path: '*', element: <NotFound /> },
    ],
  },
])

function NotFound() {
  const t = useT()
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 p-8 text-center">
      <p className="text-lg font-semibold">{t.notFound.title}</p>
      <a href="/" className="min-h-11 rounded-full bg-primary px-5 py-3 font-semibold text-on-primary">
        {t.notFound.home}
      </a>
    </main>
  )
}
