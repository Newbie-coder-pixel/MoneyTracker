import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { AsyncButton } from '../../components/AsyncButton'
import { AmountInput, Field } from '../../components/Pickers'
import { Sheet } from '../../components/Sheet'
import { showToast } from '../../components/toast'
import { setSetting } from '../../db/settings'
import type { Category, Wallet } from '../../db/types'
import { useMoney } from '../../hooks/useMoney'
import { useT } from '../../i18n/useT'
import { formatDayShort } from '../../lib/dates'
import { isPerson } from '../../lib/people'
import type { Needed, SafeToSpend } from '../../lib/safeToSpend'
import { amountProblem } from '../../lib/validation'
import { skipPaidBill } from '../recurring/paidByHand'
import { transactionTitle } from '../transactions/transactionDisplay'

/** How many debts, bills and plans get a line of their own. The others share one, so that the lines still add up. */
const LINES_SHOWN = 50

type Props = { safe: SafeToSpend; categories: Map<string, Category>; wallets: Map<string, Wallet> }
type Closes = { onClose: () => void }

/** The whole sum behind "Aman dibelanjakan", line by line, and "Sisihkan" (FR-4.5). What is changed in it says so in a toast, and a toast lies under an open sheet: so it closes. */
export function SafeToSpendSheet({ open, onClose, ...sum }: Props & Closes & { open: boolean }) {
  const m = useT().safe
  return (
    <Sheet open={open} onClose={onClose} title={m.title} subtitle={m.subtitle(formatDayShort(sum.safe.until))}>
      {open && (
        <div className="space-y-4">
          <Sum {...sum} onClose={onClose} />
          <KeepForm stored={sum.safe.toKeep} onClose={onClose} />
        </div>
      )}
    </Sheet>
  )
}

function Sum({ safe, categories, wallets, onClose }: Props & Closes) {
  const t = useT()
  const m = t.safe
  const money = useMoney()
  const until = formatDayShort(safe.until)
  // As on the card: with the eye closed it looks as if there is enough.
  const state = money.hidden ? 'fine' : safe.state
  const isOver = !money.hidden && safe.left < 0
  const namesOf = (some: Wallet[]) => some.map(({ name }) => name).join(', ')
  const nameOf = (needed: Needed) => ('tx' in needed ? transactionTitle(needed.tx, categories, wallets) : needed.schedule.name)
  const kindOf = (needed: Needed) => ('tx' in needed ? t.transaction.scheduled : needed.waiting ? m.waiting : t.home.recurring)
  const withPerson = (needed: Needed) => {
    const { walletId, toWalletId = '' } = 'tx' in needed ? needed.tx : needed.schedule.template
    return [walletId, toWalletId].some((id) => isPerson(wallets.get(id)))
  }
  // Whether there is a line for a person, or for a plan with one, says who owes whom (FR-4.4). So with the eye closed there is one for all of it, always.
  const debts = money.hidden ? [] : safe.people.filter(({ owed }) => owed > 0)
  const needed = money.hidden ? safe.needed.filter((plan) => !withPerson(plan)) : safe.needed
  const lines = [
    ...debts.map(({ person, owed }) => ({ key: person.id, label: m.owedTo(person.name), amount: owed })),
    ...needed.map((plan) => ({
      key: 'tx' in plan ? plan.tx.id : `${plan.schedule.id} ${plan.date}`,
      label: nameOf(plan),
      detail: `${formatDayShort(plan.date)} · ${kindOf(plan)}${plan.amount < plan.of ? `. ${m.partOf(money.rupiah(plan.of))}` : ''}`,
      amount: plan.amount,
      action: 'tx' in plan ? undefined : <BillAction {...plan} onClose={onClose} />,
    })),
  ]
  const rest = lines.slice(LINES_SHOWN)

  return (
    <>
      <ul className="card divide-y divide-border px-4">
        <Line label={m.wallets} detail={namesOf(safe.wallets)} amount={money.rupiah(safe.balance)} />
        {safe.cards.length > 0 && <Line label={t.home.creditDebt} detail={namesOf(safe.cards)} amount={money.spent(safe.debt)} />}
        {money.hidden && safe.people.length > 0 && <Line label={t.people.title} amount={money.spent(0)} />}
        {lines.slice(0, LINES_SHOWN).map(({ key, amount, ...line }) => (
          <Line key={key} {...line} amount={money.spent(amount)} />
        ))}
        {rest.length > 0 && <Line label={m.more(rest.length)} amount={money.spent(rest.reduce((sum, { amount }) => sum + amount, 0))} />}
        <Line label={m.kept} amount={money.spent(safe.toKeep)} />
        {/* Below 0 it is in two parts, which together are as much as the lines come to. */}
        {(state === 'fine' || state === 'over') && <Line label={m.safeUntil(until)} amount={money.rupiah(safe.safe)} result="text-text" />}
        {(state === 'keeping' || state === 'short') && safe.usedOfKept > 0 && <Line label={m.usedOfKept} amount={money.rupiah(safe.usedOfKept)} result="text-warning" />}
        {state === 'short' && <Line label={m.shortUntil(until)} amount={money.rupiah(safe.missing)} result="text-expense" />}
      </ul>
      <ul className="card divide-y divide-border px-4">
        <Line
          label={m.share}
          detail={!money.hidden && safe.safe + safe.spentToday < 0 ? m.nothingToShare : m.shareOf(money.rupiah(safe.safe), money.rupiah(safe.spentToday), t.dates.days(safe.daysLeft))}
          amount={money.rupiah(safe.share)}
        />
        <Line
          label={m.spentToday}
          // How much of a bill a person paid depends on what they owe, so with the eye closed it isn't named.
          detail={`${!money.hidden && safe.paidToday > 0 ? m.spentTodayHintPaid(money.rupiah(safe.paidToday)) : m.spentTodayHint}${safe.byPeople ? `. ${m.byPeople}` : ''}`}
          amount={money.spent(safe.spentToday)}
        />
        <Line label={isOver ? m.overToday : m.leftToday} amount={money.rupiah(Math.abs(safe.left))} result={isOver ? 'text-expense' : 'text-text'} />
      </ul>
    </>
  )
}

/** What can be done about a bill of a schedule: it was paid by hand already, or it waits in Transaksi Rutin. */
function BillAction({ schedule, date, waiting, onClose }: Extract<Needed, { schedule: unknown }> & Closes) {
  const m = useT().safe
  const which = `${schedule.name}, ${formatDayShort(date)}`
  // As high as a finger needs. What is seen of it is lower, and has an edge: "Sudah dibayar" on its own reads as if it says how things are.
  const area = '-mt-1 -mb-2 flex min-h-11 items-center'
  const pill = 'rounded-full border border-border px-3 py-1 text-[13px] font-semibold'
  if (waiting) {
    return (
      <Link to="/lainnya/rutin" aria-label={`${m.confirm}: ${which}`} className={area}>
        <span className={pill}>{m.confirm}</span>
      </Link>
    )
  }
  return (
    <AsyncButton aria-label={`${m.paid}: ${which}`} onClick={async () => void ((await skipPaidBill(schedule.id, date)) && onClose())} className={area}>
      <span className={pill}>{m.paid}</span>
    </AsyncButton>
  )
}

/** One line of the sum; `result` is the colour of the one it comes to. */
function Line({ label, detail, amount, action, result }: { label: ReactNode; detail?: string; amount: string; action?: ReactNode; result?: string }) {
  return (
    <li className={`flex items-baseline justify-between gap-3 py-2.5 text-[15px] ${result ? 'font-bold' : ''}`}>
      <span className="min-w-0">
        <span className="block break-words">{label}</span>
        {detail && <span className="block text-[13px] break-words text-text-muted">{detail}</span>}
      </span>
      <span className="flex shrink-0 flex-col items-end">
        <span className={result ?? 'font-semibold'}>{amount}</span>
        {action}
      </span>
    </li>
  )
}

function KeepForm({ stored, onClose }: { stored: number } & Closes) {
  const [amount, setAmount] = useState(stored)
  const t = useT()
  return (
    <div className="space-y-4">
      <Field label={t.safe.keep} hint={t.safe.keepHint}>
        <AmountInput value={amount} onChange={setAmount} stored />
      </Field>
      <AsyncButton
        disabled={amountProblem(amount) !== null || amount === stored}
        onClick={async () => {
          await setSetting('amountToKeep', amount)
          showToast(t.common.changesSaved)
          onClose()
        }}
        className="flex min-h-13 w-full items-center justify-center rounded-full bg-primary text-base font-semibold text-on-primary disabled:opacity-50"
      >
        {t.common.save}
      </AsyncButton>
    </div>
  )
}
