import { ArrowDownLeft, ArrowUpRight, HandHeart, Pencil } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { AppHeader } from '../../components/AppHeader'
import { IconBadge } from '../../components/IconBadge'
import { PageLoading } from '../../components/PageLoading'
import { FROM_PARENT, useBackTo } from '../../hooks/useBack'
import { useMoney } from '../../hooks/useMoney'
import { useT } from '../../i18n/useT'
import { formatDayShortYear } from '../../lib/dates'
import { debtDetail } from '../../lib/people'
import { ALL_TIME, PERIOD_PARAM } from '../transactions/historyScope'
import { useTransactionSheet } from '../transactions/useTransactionSheet'
import { useWalletPage } from '../wallets/useWalletPage'
import { ActionButton, WalletEnd, WalletHistory } from '../wallets/walletPageParts'
import { actionsFor, canLetOff, GOES_OUT } from './actions'
import { Debt, DebtAmount } from './Debt'

/** Someone from "Utang piutang" (FR-11.3): what is owed, what can be done about it, and what happened so far. */
export function PersonPage() {
  const { id = '' } = useParams()
  const backToList = useBackTo('/lainnya/utang')
  const sheet = useTransactionSheet()
  const data = useWalletPage(id, true)
  const t = useT()
  const m = t.people
  const money = useMoney()

  if (!data) {
    return (
      <>
        <AppHeader title={m.title} back />
        {data === null ? <p className="p-8 text-center text-text-muted">{m.notFound}</p> : <PageLoading />}
      </>
    )
  }

  const { wallet: person, balance } = data
  const { name } = person
  const owed = balance !== 0 && !money.hidden

  return (
    <>
      <AppHeader
        title={name}
        back
        actions={
          <Link to={`/lainnya/utang/${id}/ubah`} state={FROM_PARENT} aria-label={m.edit} className="grid size-11 shrink-0 place-items-center rounded-full glass active:bg-surface-muted">
            <Pencil className="size-5" aria-hidden="true" />
          </Link>
        }
      />
      <main className="space-y-4 p-4">
        <section aria-label={m.title} className="card p-5">
          <div className="flex items-center gap-3">
            <IconBadge icon={person.icon} color={person.color} size="lg" />
            <p className="min-w-0 flex-1 text-[15px] leading-snug text-text-muted">
              <Debt person={person} balance={balance} amount={null} />
            </p>
          </div>
          {(balance !== 0 || money.hidden) && (
            <p className="mt-3 text-[1.75rem] leading-9 tracking-tight">
              <DebtAmount balance={balance} />
            </p>
          )}
          {(person.archived || (person.payLater && !money.hidden)) && (
            <p className="mt-3 border-t border-border pt-3 text-[13px] text-text-muted">
              {[person.archived && t.common.archivedTag, person.payLater && !money.hidden && m.payLater].filter(Boolean).join(' · ')}
            </p>
          )}
        </section>

        {!person.archived && (
          <div className="grid grid-cols-2 gap-2 text-[13px] font-semibold">
            {actionsFor(balance, money.hidden).map((action, i) => {
              const out = GOES_OUT[action]
              const Icon = out ? ArrowUpRight : ArrowDownLeft
              return (
                <ActionButton
                  key={action}
                  icon={<Icon className="size-5" aria-hidden="true" />}
                  label={m.actions[action]}
                  onClick={() => sheet.openAdd('transfer', out ? { to: id } : { from: id })}
                  primary={i === 0 && owed}
                />
              )
            })}
            {canLetOff(balance, money.hidden) && (
              <button
                type="button"
                onClick={() => sheet.openAdd('expense', { letOff: id })}
                className="col-span-2 flex min-h-12 items-center justify-center gap-2 rounded-xl border border-border bg-surface active:bg-surface-muted"
              >
                <HandHeart className="size-5" aria-hidden="true" /> {balance < 0 && !money.hidden ? m.letOffMe : m.letOff}
              </button>
            )}
          </div>
        )}

        <WalletHistory page={data} all={`/riwayat?wallet=${id}&${PERIOD_PARAM}=${ALL_TIME}`} none={m.noTransactions(name)} showDate>
          {person.initialBalance !== 0 && !money.hidden && (
            <p className="flex flex-wrap justify-between gap-x-3 border-t border-border px-4 py-3 text-[13px] text-text-muted">
              <span>{m.opening(formatDayShortYear(person.initialDate))}</span>
              <span>{debtDetail(person.initialBalance, money)}</span>
            </p>
          )}
        </WalletHistory>
        <WalletEnd
          page={data}
          texts={{ archived: m.nowArchived(name), restored: m.nowRestored(name), deleted: m.nowDeleted(name), delete: m.delete }}
          onDeleted={backToList}
        />
      </main>
    </>
  )
}
