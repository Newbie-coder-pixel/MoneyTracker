import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, ChevronRight, Eye, EyeOff, ReceiptText, Repeat } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { AppHeader } from '../../components/AppHeader'
import { EmptyState } from '../../components/EmptyState'
import { PageLoading } from '../../components/PageLoading'
import { useCategoryMap, useWalletMap } from '../../db/hooks'
import { db } from '../../db/schema'
import { getSettings, setSetting } from '../../db/settings'
import { TOTAL_BUDGET_ID } from '../../db/types'
import { useMoney } from '../../hooks/useMoney'
import { useToday } from '../../hooks/useToday'
import { useT } from '../../i18n/useT'
import { computeBalances, totalBalance, totalCreditDebt } from '../../lib/balance'
import { upcomingBills } from '../../lib/bills'
import { budgetLevel, budgetPercent, perDayAllowance } from '../../lib/budget'
import { formatDayLong, formatDayShort } from '../../lib/dates'
import { earlySalary } from '../../lib/earlySalary'
import { compareNewestFirst } from '../../lib/filter'
import { debtTotals, isPerson } from '../../lib/people'
import { daysRemaining, monthPeriodOf, periodConfig } from '../../lib/period'
import { isActiveSchedule, tooManyMissed } from '../../lib/recurring'
import { safeToSpend } from '../../lib/safeToSpend'
import { flowTotals, percentText, spentByCategory } from '../../lib/stats'
import { InstallBanner } from '../../pwa/InstallBanner'
import { BackupBanner } from '../backup/BackupBanner'
import { TooManyMissedNote } from '../recurring/TooManyMissedNote'
import { PaydayBanner } from '../settings/PaydayBanner'
import { ReminderBell } from '../reminders/ReminderBell'
import { TransactionRow } from '../transactions/TransactionRow'
import { useTransactionSheet } from '../transactions/useTransactionSheet'
import { SafeToSpendCard } from './SafeToSpendCard'
import { SafeToSpendSheet } from './SafeToSpendSheet'

/** How many bills are listed. More than any real week has, but hundreds of schedules must not hold up this screen. */
const BILLS_SHOWN = 50

const LEVEL_BAR = { safe: 'bg-accent', warning: 'bg-warning', over: 'bg-expense' }

function useHomeData() {
  const today = useToday()
  const raw = useLiveQuery(async () => {
    const [settings, wallets, txs, recurring, occurrences, budgets] = await Promise.all([
      getSettings(),
      db.wallets.toArray(),
      db.transactions.toArray(),
      db.recurring.toArray(),
      db.recurringOccurrences.toArray(),
      db.budgets.toArray(),
    ])
    return { settings, wallets: wallets.sort((a, b) => a.order - b.order), txs, recurring, occurrences, budgets }
  })

  return useMemo(() => {
    if (!raw) return undefined
    const { settings, wallets, txs, recurring, occurrences, budgets } = raw
    const rule = periodConfig(settings)
    const period = monthPeriodOf(today, rule)
    const balances = computeBalances(wallets, txs, today)
    const todayFlow = flowTotals(txs, { key: today, start: today, end: today }, today)
    const monthFlow = flowTotals(txs, period, today)

    // Total budget if set; otherwise the sum of category budgets vs spend in those categories.
    const periodBudgets = budgets.filter((b) => b.period === period.key)
    const total = periodBudgets.find((b) => b.categoryId === TOTAL_BUDGET_ID)
    const spent = spentByCategory(txs, period, today)
    const budget = total
      ? { amount: total.amount, spent: monthFlow.expense }
      : periodBudgets.length
        ? {
            amount: periodBudgets.reduce((s, b) => s + b.amount, 0),
            spent: periodBudgets.reduce((s, b) => s + (spent.get(b.categoryId) ?? 0), 0),
          }
        : null

    const handled = new Set(occurrences.filter((o) => o.status !== 'pending').map((o) => `${o.recurringId}:${o.date}`))
    return {
      today,
      settings,
      wallets: wallets.filter((w) => !w.archived && !isPerson(w)),
      debts: debtTotals(wallets, balances),
      balances,
      total: totalBalance(wallets, balances),
      creditDebt: totalCreditDebt(wallets, balances),
      todayFlow,
      todayCount: txs.filter((t) => t.date === today && (t.type === 'expense' || t.type === 'income')).length,
      monthFlow,
      safe: safeToSpend({ wallets, balances, txs, recurring, occurrences }, period, today, settings.amountToKeep),
      hasBills: recurring.some((r) => r.template.type === 'expense' && isActiveSchedule(r)),
      salary: earlySalary(txs, rule, today, settings.answeredSalaries),
      budget,
      daysLeft: daysRemaining(period, today),
      bills: upcomingBills({ recurring, handled, cards: wallets, txs }, today, 7),
      pending: occurrences.filter((o) => o.status === 'pending').length,
      tooManyMissed: tooManyMissed(recurring, today),
      recent: [...txs].sort(compareNewestFirst).slice(0, 5),
      hasAny: txs.length > 0,
    }
  }, [raw, today])
}

export function HomePage() {
  const data = useHomeData()
  const categories = useCategoryMap()
  const walletMap = useWalletMap()
  const sheet = useTransactionSheet()
  const [sumOpen, setSumOpen] = useState(false)
  const t = useT()
  const money = useMoney()

  if (!data) {
    return (
      <>
        <AppHeader title={t.nav.home} />
        <PageLoading />
      </>
    )
  }

  return (
    <>
      {/* No greeting or name: the app has no account (PRD §9). */}
      <AppHeader title={t.nav.home} eyebrow={formatDayLong(data.today)} actions={<ReminderBell />} />
      <main className="space-y-4 p-4">
        <section aria-label={t.home.balance}>
          <div className="flex items-center gap-1">
            <p className="label-caps">{t.home.totalBalance}</p>
            <button
              type="button"
              onClick={() => void setSetting('hideBalance', !money.hidden)}
              aria-label={money.hidden ? t.common.showAmounts : t.common.hideAmounts}
              className="-my-3 grid size-11 place-items-center rounded-full text-text-muted"
            >
              {money.hidden ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
          <p className="mt-1 text-[2rem] leading-10 font-bold tracking-tight">{money.rupiah(data.total)}</p>
          {/* That there is a debt is an amount as well: it says that a card is below 0. */}
          {data.creditDebt > 0 && !money.hidden && (
            <p className="mt-1 text-sm text-text-muted">
              {t.home.creditDebt} <span className="font-semibold text-expense">{money.rupiah(data.creditDebt)}</span>
            </p>
          )}
          <DebtLine {...data.debts} />
          <div className="mt-3 flex items-baseline justify-between">
            <h2 className="label-caps">{t.home.wallets}</h2>
            <Link to="/lainnya/dompet" className="-my-3 flex min-h-11 items-center text-[13px] font-semibold text-accent">
              {t.home.activeAccounts(data.wallets.length)}
            </Link>
          </div>
          <ul className="-mx-4 mt-1 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
            {data.wallets.map((w) => {
              const balance = data.balances.get(w.id) ?? 0
              return (
                <li key={w.id} className="shrink-0">
                  <Link to={`/lainnya/dompet/${w.id}`} className="flex min-h-11 items-center gap-2 rounded-full glass px-3.5 text-[13px]">
                    <span className="size-2 rounded-full" style={{ background: w.color }} aria-hidden="true" />
                    <span className="text-text-muted">{w.name}</span>
                    <span className={`font-semibold ${balance < 0 && w.type !== 'credit' && !money.hidden ? 'text-expense' : ''}`}>{money.rupiah(balance)}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </section>

        {/* Each button is as wide as its label needs: equal thirds squash the icons on a 360 px phone. Below 350 px there is only room for the labels. */}
        <div className="grid grid-cols-[repeat(3,auto)] gap-2 max-[350px]:[&_svg]:hidden">
          <QuickAction icon={<ArrowDownLeft className="size-4 shrink-0" />} label={t.types.income} onClick={() => sheet.openAdd('income')} />
          <QuickAction icon={<ArrowUpRight className="size-4 shrink-0" />} label={t.types.expense} onClick={() => sheet.openAdd('expense')} />
          <QuickAction icon={<ArrowLeftRight className="size-4 shrink-0" />} label={t.types.transfer} onClick={() => sheet.openAdd('transfer')} />
        </div>

        {data.tooManyMissed && (
          <Link to="/lainnya/rutin" className="block">
            <TooManyMissedNote missed={data.tooManyMissed} />
          </Link>
        )}
        <PaydayBanner />
        <BackupBanner />
        <InstallBanner />

        <SafeToSpendCard safe={data.safe} hasIncome={data.monthFlow.income > 0} hasBills={data.hasBills} salary={data.salary} onOpen={() => setSumOpen(true)} />

        <section className="card grid grid-cols-2 divide-x divide-border py-4">
          <div className="px-4">
            <p className="label-caps">{t.home.today}</p>
            <p className="mt-1 truncate text-lg font-semibold text-expense">{money.spent(data.todayFlow.expense)}</p>
            <p className="text-xs text-text-muted">{t.home.txCount(data.todayCount)}</p>
          </div>
          <div className="px-4">
            <p className="label-caps">{t.home.thisMonth}</p>
            <p className="mt-1 truncate text-lg font-semibold text-expense">{money.spent(data.monthFlow.expense)}</p>
            <p className="text-xs text-text-muted">{t.home.incomeShort(money.receivedCompact(data.monthFlow.income))}</p>
          </div>
        </section>

        {data.budget ? (
          <Link to="/lainnya/budget" className="card block p-4">
            <div className="flex items-baseline justify-between gap-3">
              <span className="label-caps">{t.home.monthlyBudget}</span>
              <span className="text-right text-[13px]">
                <span className={`font-semibold ${data.budget.spent >= data.budget.amount ? 'text-expense' : ''}`}>{money.rupiah(data.budget.spent)}</span>
                <span className="text-text-muted"> / {money.rupiah(data.budget.amount)}</span>
              </span>
            </div>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-muted">
              <div
                className={`h-full rounded-full ${LEVEL_BAR[budgetLevel(data.budget.spent, data.budget.amount)]}`}
                style={{ width: `${Math.min(100, budgetPercent(data.budget.spent, data.budget.amount))}%` }}
              />
            </div>
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-xs text-text-muted">
              <span>
                {t.home.perDayLeft} <b className="font-semibold text-text">{money.rupiah(perDayAllowance(data.budget.amount, data.budget.spent, data.daysLeft))}</b>
              </span>
              <span>
                {t.home.budgetUsage(percentText(budgetPercent(data.budget.spent, data.budget.amount), data.budget.spent), data.daysLeft)}
              </span>
            </div>
          </Link>
        ) : (
          <Link to="/lainnya/budget" className="card flex min-h-12 items-center justify-between px-4 text-sm">
            <span className="text-text-muted">{t.home.noBudget}</span>
            <span className="font-semibold text-accent">{t.home.setBudget}</span>
          </Link>
        )}

        {data.pending > 0 && (
          <Link to="/lainnya/rutin" className="flex min-h-12 items-center gap-3 rounded-xl border border-warning/40 bg-warning-soft px-4">
            <Repeat className="size-4 shrink-0 text-warning" aria-hidden="true" />
            <span className="flex-1 text-sm font-medium">{t.home.pendingRecurring(data.pending)}</span>
            <ChevronRight className="size-4 text-text-muted" aria-hidden="true" />
          </Link>
        )}

        {data.bills.length > 0 && (
          <section>
            <SectionHead title={t.home.billsAhead} to="/lainnya/rutin" link={t.common.all} />
            <ul className="card divide-y divide-border">
              {data.bills.slice(0, BILLS_SHOWN).map((bill) => (
                <li key={bill.key} className="flex min-h-14 items-center justify-between gap-3 px-4 py-2.5">
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-semibold">{bill.name}</span>
                    <span className={`block text-[13px] ${bill.overdue ? 'font-medium text-expense' : 'text-text-muted'}`}>
                      {bill.overdue ? t.home.overdue(formatDayShort(bill.date)) : formatDayShort(bill.date)}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-[15px] font-semibold">{money.rupiah(bill.amount)}</span>
                    <span className="block text-xs text-text-muted">
                      {bill.carriedOver ? t.home.carriedOver : bill.kind === 'credit' ? t.home.creditCard : t.home.recurring}
                    </span>
                  </span>
                </li>
              ))}
              {data.bills.length > BILLS_SHOWN && (
                <li>
                  <Link to="/lainnya/rutin" className="flex min-h-12 items-center px-4 text-sm font-semibold text-accent">
                    {t.home.moreBills(data.bills.length - BILLS_SHOWN)}
                  </Link>
                </li>
              )}
            </ul>
          </section>
        )}

        <section>
          <SectionHead title={t.home.recent} to={data.hasAny ? '/riwayat' : undefined} link={t.common.all} />
          {data.recent.length ? (
            <ul className="card divide-y divide-border overflow-hidden">
              {data.recent.map((tx) => (
                <TransactionRow key={tx.id} tx={tx} categories={categories} wallets={walletMap} onOpen={sheet.openEdit} showDate />
              ))}
            </ul>
          ) : (
            <EmptyState icon={ReceiptText} message={t.common.noTransactionsYet} />
          )}
        </section>
      </main>
      <SafeToSpendSheet safe={data.safe} categories={categories} wallets={walletMap} open={sumOpen} onClose={() => setSumOpen(false)} />
    </>
  )
}

/**
 * What others owe the user and what the user owes them (FR-11.4), each only when there is something. With the eye
 * closed it only says that there is something, and not which of the two.
 */
function DebtLine({ owedToMe, iOwe }: { owedToMe: number; iOwe: number }) {
  const t = useT()
  const money = useMoney()
  if (!owedToMe && !iOwe) return null
  const part = (label: string, amount: number, look = 'text-text') => (
    <span className="whitespace-nowrap">
      {label} <span className={`font-semibold ${look}`}>{money.rupiah(amount)}</span>
    </span>
  )
  return (
    <Link to="/lainnya/utang" className="-mb-2 flex min-h-11 flex-wrap items-center gap-x-4 text-sm text-text-muted">
      {money.hidden ? (
        part(t.people.title, 0)
      ) : (
        <>
          {owedToMe > 0 && part(t.people.owedToMe, owedToMe)}
          {iOwe > 0 && part(t.people.iOweAll, iOwe, 'text-expense')}
        </>
      )}
    </Link>
  )
}

function SectionHead({ title, to, link }: { title: string; to?: string; link: string }) {
  return (
    <div className="mb-2 flex items-center justify-between">
      <h2 className="label-caps">{title}</h2>
      {to && (
        <Link to={to} className="-my-3 flex min-h-11 items-center text-[13px] font-semibold text-accent">
          {link}
        </Link>
      )}
    </div>
  )
}

function QuickAction({ icon, label, onClick }: { icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-11 items-center justify-center gap-1.5 rounded-full glass px-1 text-[13px] font-semibold active:bg-surface-muted"
    >
      {icon}
      {label}
    </button>
  )
}
