import { useLiveQuery } from 'dexie-react-hooks'
import { Archive, ArchiveRestore, ArrowLeftRight, CircleMinus, CreditCard, Pencil, SlidersHorizontal, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { AppHeader } from '../../components/AppHeader'
import { AsyncButton } from '../../components/AsyncButton'
import { PageLoading } from '../../components/PageLoading'
import { IconBadge } from '../../components/IconBadge'
import { AmountInput, ConfirmButton, Field } from '../../components/Pickers'
import { Sheet } from '../../components/Sheet'
import { showToast } from '../../components/toast'
import { WarningNote } from '../../components/WarningNote'
import { useCategoryMap, useWalletMap } from '../../db/hooks'
import { db } from '../../db/schema'
import { createAdjustment } from '../../db/transactions'
import type { Wallet } from '../../db/types'
import { archiveBlocker, archiveWallet, canDeleteWallet, deleteWallet, unarchiveWallet } from '../../db/wallets'
import { FROM_PARENT, useBackTo } from '../../hooks/useBack'
import { useMoney } from '../../hooks/useMoney'
import { useToday } from '../../hooks/useToday'
import { adjustmentFor, computeBalances } from '../../lib/balance'
import { cardStatement, limitUsage } from '../../lib/creditCard'
import { formatDayShort, formatDayShortYear } from '../../lib/dates'
import { compareNewestFirst } from '../../lib/filter'
import { formatNumber } from '../../lib/money'
import { percentText } from '../../lib/stats'
import { debtProblem } from '../../lib/validation'
import { TransactionRow } from '../transactions/TransactionRow'
import { useTransactionSheet } from '../transactions/useTransactionSheet'
import { rich } from '../../i18n/rich'
import { useT } from '../../i18n/useT'

export function WalletDetailPage() {
  const { id = '' } = useParams()
  const backToList = useBackTo('/lainnya/dompet')
  const sheet = useTransactionSheet()
  const categories = useCategoryMap()
  const wallets = useWalletMap()
  const [adjusting, setAdjusting] = useState(false)
  const today = useToday()
  const t = useT()
  const m = t.wallets
  const money = useMoney()

  const data = useLiveQuery(async () => {
    const [allWallets, txs] = await Promise.all([db.wallets.toArray(), db.transactions.toArray()])
    const wallet = allWallets.find((w) => w.id === id)
    if (!wallet) return null
    const balance = computeBalances(allWallets, txs, today).get(id) ?? 0
    const own = txs.filter((tx) => tx.walletId === id || tx.toWalletId === id).sort(compareNewestFirst)
    return {
      wallet,
      balance,
      recent: own.slice(0, 10),
      count: own.length,
      statement: wallet.type === 'credit' ? cardStatement(wallet, txs, today) : null,
      blocker: wallet.archived ? null : await archiveBlocker(id, today),
      deletable: await canDeleteWallet(id),
    }
  }, [id, today])

  if (data === undefined) {
    return (
      <>
        <AppHeader title={m.title} back />
        <PageLoading />
      </>
    )
  }
  if (data === null) {
    return (
      <>
        <AppHeader title={m.title} back />
        <p className="p-8 text-center text-text-muted">{m.notFound}</p>
      </>
    )
  }

  const { wallet, balance, statement } = data
  const isCredit = wallet.type === 'credit'
  const debt = Math.max(0, -balance)
  // Nothing says that a hidden balance is below 0.
  const below = balance < 0 && !money.hidden

  const run = async (action: () => Promise<void>, message: string, after?: () => void) => {
    try {
      await action()
      showToast(message)
      after?.()
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e), { tone: 'danger', duration: 5000 })
    }
  }

  return (
    <>
      <AppHeader
        title={wallet.name}
        back
        actions={
          <Link to={`/lainnya/dompet/${wallet.id}/ubah`} state={FROM_PARENT} aria-label={m.edit} className="grid size-11 shrink-0 place-items-center rounded-full glass active:bg-surface-muted">
            <Pencil className="size-5" aria-hidden="true" />
          </Link>
        }
      />
      <main className="space-y-4 p-4">
        <section className="rounded-xl border border-border bg-surface p-5">
          <div className="flex items-center gap-3">
            <IconBadge icon={wallet.icon} color={wallet.color} size="lg" />
            <div>
              <p className="text-sm text-text-muted">
                {m.types[wallet.type]}
                {wallet.archived ? m.archivedSuffix : ''}
              </p>
              <p className="label-caps mt-0.5">{isCredit ? m.currentDebt : m.balance}</p>
            </div>
          </div>
          <p className={`mt-3 text-[2rem] leading-10 font-bold tracking-tight ${below ? 'text-expense' : ''}`}>
            {money.rupiah(isCredit ? debt : balance)}
          </p>
          {!isCredit && below && <p className="mt-1 text-sm text-warning">{m.negativeHint}</p>}
        </section>

        {wallet.initialDate > today && <WarningNote>{m.futureOpeningNote(formatDayShortYear(wallet.initialDate))}</WarningNote>}

        {isCredit && (
          <section className="space-y-3 rounded-xl border border-border bg-surface p-4">
            {wallet.creditLimit ? (
              <div>
                <div className="flex justify-between text-sm">
                  <span className="font-semibold">{m.limitUsage}</span>
                  <span className={limitUsage(balance, wallet.creditLimit) >= 0.8 ? 'font-semibold text-expense' : 'text-text-muted'}>
                    {percentText(Math.round(limitUsage(balance, wallet.creditLimit) * 100), debt)}
                  </span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-muted">
                  <div
                    className={`h-full rounded-full ${limitUsage(balance, wallet.creditLimit) >= 0.8 ? 'bg-expense' : 'bg-accent'}`}
                    style={{ width: `${Math.min(100, limitUsage(balance, wallet.creditLimit) * 100)}%` }}
                  />
                </div>
                <p className="mt-2 text-sm text-text-muted">
                  {rich(m.limitLeft, { left: <b className="text-text">{money.rupiah(Math.max(0, wallet.creditLimit - debt))}</b>, limit: money.rupiah(wallet.creditLimit) })}
                </p>
              </div>
            ) : null}
            {statement ? (
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-border bg-surface-muted p-3">
                  <p className="label-caps">{m.lastStatement}</p>
                  <p className="font-bold tabular-nums">{money.rupiah(statement.billAmount)}</p>
                  <p className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${statement.paid ? 'bg-income-soft text-income' : 'bg-expense-soft text-expense'}`}>
                    {statement.paid ? m.paid : statement.overdue ? m.overdue : m.unpaid}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-surface-muted p-3">
                  <p className="label-caps">{m.due}</p>
                  <p className="font-bold">{formatDayShortYear(statement.dueDate)}</p>
                  <p className="mt-1 text-xs text-text-muted">{m.printed(formatDayShortYear(statement.statementDate))}</p>
                </div>
                {/* An older bill that wasn't fully paid is part of this one; payments settle it first. */}
                {statement.carriedOver > 0 && (
                  <dl className="col-span-2 space-y-2 rounded-xl border border-border bg-surface-muted p-3 text-sm">
                    <div className="flex items-baseline justify-between gap-3">
                      <dt>
                        {m.carriedOver}
                        {today > statement.carriedOverDueDate && (
                          <span className="block text-xs font-medium text-expense">{t.home.overdue(formatDayShort(statement.carriedOverDueDate))}</span>
                        )}
                      </dt>
                      <dd className="shrink-0 font-semibold text-expense tabular-nums">{money.rupiah(statement.carriedOver)}</dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-3">
                      <dt>{m.newCharges}</dt>
                      <dd className="shrink-0 font-semibold tabular-nums">{money.rupiah(statement.newCharges)}</dd>
                    </div>
                  </dl>
                )}
              </div>
            ) : (
              <p className="text-sm text-text-muted">{m.setBillingDays}</p>
            )}
          </section>
        )}

        {!wallet.archived && (
          <div className="grid grid-cols-3 gap-2 text-[13px] font-semibold">
            {isCredit ? (
              <ActionButton icon={<CreditCard className="size-5" />} label={m.payBill} onClick={() => sheet.openAdd('transfer', { to: wallet.id })} primary />
            ) : (
              <ActionButton icon={<ArrowLeftRight className="size-5" />} label={t.types.transfer} onClick={() => sheet.openAdd('transfer', { from: wallet.id })} />
            )}
            <ActionButton icon={<CircleMinus className="size-5" />} label={m.record} onClick={() => sheet.openAdd('expense', { from: wallet.id })} />
            <ActionButton icon={<SlidersHorizontal className="size-5" />} label={m.adjust} onClick={() => setAdjusting(true)} />
          </div>
        )}

        <section className="card overflow-hidden">
          <div className="flex min-h-12 items-center justify-between border-b border-border px-4">
            <h2 className="label-caps">{m.transactions}</h2>
            {data.count > 10 && (
              <Link to={`/riwayat?wallet=${wallet.id}`} className="text-sm font-semibold text-accent">
                {m.allCount(data.count)}
              </Link>
            )}
          </div>
          {data.recent.length ? (
            <ul className="divide-y divide-border">
              {data.recent.map((tx) => (
                <TransactionRow key={tx.id} tx={tx} categories={categories} wallets={wallets} onOpen={sheet.openEdit} />
              ))}
            </ul>
          ) : (
            <p className="p-4 text-sm text-text-muted">{m.noTransactions}</p>
          )}
        </section>

        <section className="space-y-2">
          {wallet.archived ? (
            <AsyncButton
              icon={<ArchiveRestore className="size-5" aria-hidden="true" />}
              onClick={() => run(() => unarchiveWallet(wallet.id), m.restored)}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full glass font-semibold"
            >
              {m.unarchive}
            </AsyncButton>
          ) : (
            <>
              <AsyncButton
                icon={<Archive className="size-5" aria-hidden="true" />}
                disabled={!!data.blocker}
                onClick={() => run(() => archiveWallet(wallet.id), m.archived)}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full glass font-semibold disabled:opacity-50"
              >
                {t.common.archive}
              </AsyncButton>
              {data.blocker && <p className="px-2 text-xs text-text-muted">{data.blocker}</p>}
            </>
          )}
          {data.deletable && (
            <ConfirmButton
              label={
                <>
                  <Trash2 className="size-5" aria-hidden="true" /> {m.deleteWallet}
                </>
              }
              confirmLabel={t.common.tapAgainToDelete}
              onConfirm={() => run(() => deleteWallet(wallet.id), m.deleted, backToList)}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-expense/30 font-semibold text-expense"
            />
          )}
        </section>
      </main>

      <Sheet open={adjusting} onClose={() => setAdjusting(false)} title={m.adjustTitle} subtitle={m.adjustSubtitle}>
        {adjusting && <AdjustForm wallet={wallet} balance={balance} onDone={() => setAdjusting(false)} />}
      </Sheet>
    </>
  )
}

function ActionButton({ icon, label, onClick, primary }: { icon: ReactNode; label: string; onClick: () => void; primary?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl border ${primary ? 'border-primary bg-primary text-on-primary' : 'border-border bg-surface active:bg-surface-muted'}`}
    >
      {icon}
      {label}
    </button>
  )
}

/** FR-3.4: records the difference as an adjustment that charts ignore. */
function AdjustForm({ wallet, balance, onDone }: { wallet: Wallet; balance: number; onDone: () => void }) {
  const isCredit = wallet.type === 'credit'
  // Credit cards: the user enters the real debt (positive).
  const [actual, setActual] = useState(isCredit ? -balance : balance)
  const refused = isCredit && debtProblem(actual) !== null
  // 0 as long as what is typed is not an amount: there is nothing to save then.
  const delta = refused ? 0 : adjustmentFor(balance, isCredit ? 0 - actual : actual) || 0
  const t = useT()
  const m = t.wallets
  const money = useMoney()

  return (
    <div className="space-y-4">
      <p className="text-sm text-text-muted">
        {rich(isCredit ? m.appDebt : m.appBalance, { amount: <b className="text-text">{money.rupiah(isCredit ? -balance : balance)}</b> })}
      </p>
      <Field label={isCredit ? m.actualDebt : m.actualBalance}>
        <AmountInput value={actual} onChange={setActual} signed={!isCredit} noMinus={t.validation.debtMinus(formatNumber(25_000))} stored />
      </Field>
      <p className="rounded-xl border border-border bg-surface-muted px-4 py-3 text-sm">
        {rich(m.adjustment, { amount: <b className="tabular-nums">{money.signed(delta)}</b> })}
        <span className="block text-xs text-text-muted">{m.adjustmentNotCounted}</span>
      </p>
      <AsyncButton
        disabled={delta === 0}
        onClick={async () => {
          await createAdjustment(wallet.id, delta)
          showToast(m.adjusted)
          onDone()
        }}
        className="flex min-h-13 w-full items-center justify-center rounded-full bg-primary text-base font-semibold text-on-primary disabled:opacity-50"
      >
        {m.saveAdjustment}
      </AsyncButton>
    </div>
  )
}
