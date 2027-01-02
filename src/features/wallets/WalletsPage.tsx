import { ChevronRight, Eye, EyeOff, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { AppHeader } from '../../components/AppHeader'
import { PageLoading } from '../../components/PageLoading'
import { IconBadge } from '../../components/IconBadge'
import { useBalances } from '../../db/hooks'
import type { Wallet } from '../../db/types'
import { FROM_PARENT } from '../../hooks/useBack'
import { useMoney } from '../../hooks/useMoney'
import { useToday } from '../../hooks/useToday'
import { isInTotal } from '../../lib/people'
import { isOwnWallet, WALLET_TYPES } from './walletTypes'
import { useT } from '../../i18n/useT'

export function WalletsPage() {
  const data = useBalances()
  const [showArchived, setShowArchived] = useState(false)
  const t = useT()
  const money = useMoney()
  if (!data) {
    return (
      <>
        <AppHeader title={t.wallets.title} back />
        <PageLoading />
      </>
    )
  }

  // People have a list of their own (FR-11.2).
  const own = data.wallets.filter(isOwnWallet)
  const active = own.filter((w) => !w.archived)
  const archived = own.filter((w) => w.archived)
  const groups = [...new Set(WALLET_TYPES.map((info) => info.group))].map((group) => ({
    group,
    wallets: active.filter((w) => WALLET_TYPES.find((info) => info.type === w.type)?.group === group),
  }))
  const assets = active.filter(isInTotal).reduce((s, w) => s + Math.max(0, data.balances.get(w.id) ?? 0), 0)

  return (
    <>
      <AppHeader
        title={t.wallets.title}
        back
        actions={
          <Link to="/lainnya/dompet/baru" state={FROM_PARENT} className="flex min-h-11 items-center gap-1 rounded-full bg-primary px-4 text-sm font-semibold text-on-primary">
            <Plus className="size-4" aria-hidden="true" /> {t.common.add}
          </Link>
        }
      />
      <main className="space-y-5 p-4">
        <section className="card p-5">
          <p className="label-caps">{t.wallets.totalBalance}</p>
          <p className="mt-1 text-[2rem] leading-10 font-bold tracking-tight">{money.rupiah(data.total)}</p>
          <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1 border-t border-border pt-3 text-[13px] text-text-muted">
            <span className="flex items-center gap-2">
              <span className="size-2 rounded-full bg-income" aria-hidden="true" />
              {t.wallets.assets} <b className="font-semibold text-text">{money.rupiah(assets)}</b>
            </span>
            {/* As on Beranda: with the eye closed nothing says that a card is below 0. */}
            {data.creditDebt > 0 && !money.hidden && (
              <span className="flex items-center gap-2">
                <span className="size-2 rounded-full bg-expense" aria-hidden="true" />
                {t.wallets.debt} <b className="font-semibold text-expense">{money.rupiah(data.creditDebt)}</b>
              </span>
            )}
          </div>
        </section>

        {groups.map(
          ({ group, wallets }) =>
            wallets.length > 0 && (
              <section key={group}>
                <h2 className="mb-2 label-caps">{t.wallets.groups[group]}</h2>
                <ul className="card divide-y divide-border overflow-hidden">
                  {wallets.map((w) => (
                    <WalletRow key={w.id} wallet={w} balance={data.balances.get(w.id) ?? 0} />
                  ))}
                </ul>
              </section>
            ),
        )}

        {archived.length > 0 && (
          <section>
            <button
              type="button"
              onClick={() => setShowArchived(!showArchived)}
              className="flex min-h-11 items-center gap-2 px-1 text-sm font-semibold text-text-muted"
            >
              {showArchived ? <EyeOff className="size-4" /> : <Eye className="size-4" />} {t.common.archivedCount(archived.length)}
            </button>
            {showArchived && (
              <ul className="card divide-y divide-border overflow-hidden opacity-80">
                {archived.map((w) => (
                  <WalletRow key={w.id} wallet={w} balance={data.balances.get(w.id) ?? 0} />
                ))}
              </ul>
            )}
          </section>
        )}
      </main>
    </>
  )
}

function WalletRow({ wallet, balance }: { wallet: Wallet; balance: number }) {
  const money = useMoney()
  // Nothing says that a hidden balance is below 0.
  const below = balance < 0 && !money.hidden
  const isCredit = wallet.type === 'credit'
  const today = useToday()
  const t = useT()
  return (
    <li className="flex items-center">
      <Link to={`/lainnya/dompet/${wallet.id}`} state={FROM_PARENT} className="flex min-h-16 min-w-0 flex-1 items-center gap-3 px-4 py-3 active:bg-surface-muted">
        <IconBadge icon={wallet.icon} color={wallet.color} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold">{wallet.name}</span>
          <span className="block text-xs text-text-muted">
            {!wallet.includeInTotal ? t.wallets.notInTotal : !below ? '' : isCredit ? t.wallets.debt : t.wallets.negative}
          </span>
          {wallet.initialDate > today && <span className="block text-xs font-medium text-warning">{t.wallets.futureOpening}</span>}
        </span>
        <span className={`shrink-0 font-semibold tabular-nums ${below ? 'text-expense' : ''}`}>{money.rupiah(balance)}</span>
        <ChevronRight className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
      </Link>
    </li>
  )
}
