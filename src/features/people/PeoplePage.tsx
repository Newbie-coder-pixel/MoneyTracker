import { ChevronRight, Eye, EyeOff, HandCoins, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { AppHeader } from '../../components/AppHeader'
import { EmptyState } from '../../components/EmptyState'
import { IconBadge } from '../../components/IconBadge'
import { PageLoading } from '../../components/PageLoading'
import { useBalances } from '../../db/hooks'
import type { Wallet } from '../../db/types'
import { FROM_PARENT } from '../../hooks/useBack'
import { useMoney } from '../../hooks/useMoney'
import { useT } from '../../i18n/useT'
import { debtTotals, inOrder, isPerson } from '../../lib/people'
import { Debt } from './Debt'

/** "Utang piutang" in Lainnya (FR-11.2): who owes the user, whom the user owes, and how much. */
export function PeoplePage() {
  const data = useBalances()
  const [showArchived, setShowArchived] = useState(false)
  const t = useT()
  const m = t.people
  const money = useMoney()
  if (!data) {
    return (
      <>
        <AppHeader title={m.title} back />
        <PageLoading />
      </>
    )
  }

  const { balances } = data
  const people = inOrder(data.wallets.filter(isPerson), balances, money.hidden)
  const active = people.filter((p) => !p.archived)
  const archived = people.filter((p) => p.archived)
  const { owedToMe, iOwe } = debtTotals(people, balances)
  const list = (rows: Wallet[], look = '') => (
    <ul className={`card divide-y divide-border overflow-hidden ${look}`}>
      {rows.map((person) => (
        <PersonRow key={person.id} person={person} balance={balances.get(person.id) ?? 0} />
      ))}
    </ul>
  )

  return (
    <>
      <AppHeader
        title={m.title}
        back
        actions={
          <Link to="/lainnya/utang/baru" state={FROM_PARENT} className="flex min-h-11 items-center gap-1 rounded-full bg-primary px-4 text-sm font-semibold text-on-primary">
            <Plus className="size-4" aria-hidden="true" /> {t.common.add}
          </Link>
        }
      />
      <main className="space-y-5 p-4">
        {active.length ? (
          <>
            <dl className="card divide-y divide-border">
              <Total label={m.owedToMe} hint={m.owedToMeHint} amount={owedToMe} />
              <Total label={m.iOweAll} hint={m.iOweAllHint} amount={iOwe} owed />
            </dl>
            {list(active)}
          </>
        ) : (
          <EmptyState icon={HandCoins} message={m.empty} />
        )}

        {archived.length > 0 && (
          <section>
            <button type="button" onClick={() => setShowArchived(!showArchived)} className="flex min-h-11 items-center gap-2 px-1 text-sm font-semibold text-text-muted">
              {showArchived ? <EyeOff className="size-4" /> : <Eye className="size-4" />} {t.common.archivedCount(archived.length)}
            </button>
            {showArchived && list(archived, 'opacity-80')}
          </section>
        )}
      </main>
    </>
  )
}

/** Both are always there, so that nothing is said by one that is missing. */
function Total({ label, hint, amount, owed = false }: { label: string; hint: string; amount: number; owed?: boolean }) {
  const money = useMoney()
  return (
    <div className="flex items-baseline justify-between gap-3 px-4 py-3">
      <dt className="min-w-0">
        <span className="label-caps block">{label}</span>
        <span className="block text-xs text-text-muted">{hint}</span>
      </dt>
      <dd className={`shrink-0 text-lg font-bold tabular-nums ${owed && amount > 0 && !money.hidden ? 'text-expense' : ''}`}>{money.rupiah(amount)}</dd>
    </div>
  )
}

function PersonRow({ person, balance }: { person: Wallet; balance: number }) {
  const money = useMoney()
  const t = useT()
  return (
    <li>
      <Link to={`/lainnya/utang/${person.id}`} state={FROM_PARENT} className="flex min-h-16 items-center gap-3 px-4 py-3 active:bg-surface-muted">
        <IconBadge icon={person.icon} color={person.color} />
        <span className="min-w-0 flex-1 text-[15px] leading-snug text-text-muted">
          <Debt person={person} balance={balance} />
          {/* Only what the user owes is paid later, so with the eye closed it would say who owes whom. */}
          {person.payLater && !money.hidden && <span className="block text-xs">{t.people.payLater}</span>}
        </span>
        <ChevronRight className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
      </Link>
    </li>
  )
}
