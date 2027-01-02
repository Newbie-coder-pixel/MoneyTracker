import type { DateKey, Recurring, RecurringOccurrence, RecurringTemplate, Transaction, Wallet } from '../db/types'
import { changeFor, totalCreditDebt } from './balance'
import { addDays, toDateKey } from './dates'
import { oldestFirst } from './filter'
import { isInTotal, isPerson, owedTo } from './people'
import { daysRemaining, type Period } from './period'
import { isPaidByHand, occurrenceKey, occurrencesBetween } from './recurring'
import { isScheduled } from './scheduled'
import { sumFlows } from './stats'

export interface SafeInput {
  wallets: Wallet[]
  /** Of every wallet, today (`computeBalances`). */
  balances: Map<string, number>
  txs: Transaction[]
  recurring: Recurring[]
  occurrences: RecurringOccurrence[]
}

/**
 * Something that still needs money in this period: a date of a schedule, which may be `waiting` for "Catat" in
 * Rutin, or a "Terjadwal" transaction. With a person in it, `amount` may be only a part `of` the whole.
 */
export type Needed = { date: DateKey; amount: number; of: number } & ({ schedule: Recurring; waiting: boolean } | { tx: Transaction })

/** What is safe to spend, with every number that it comes from. */
export interface SafeToSpend {
  /** The last day of the period, and how many days there are up to then, with today. */
  until: DateKey
  daysLeft: number
  /** The wallets whose money counts, and how much is in them. */
  wallets: Wallet[]
  balance: number
  /** The cards, also one without a debt, and what is owed on all of them. */
  cards: Wallet[]
  debt: number
  /** Everyone in "Utang piutang", and what the user owes them that has to be paid soon (`owedTo`). */
  people: { person: Wallet; owed: number }[]
  /** By date, without what is in `debt` or `people` already. */
  needed: Needed[]
  /** "Sisihkan". */
  toKeep: number
  /** `balance` without the debts, everything that is needed and what is kept. Below 0 there isn't enough. */
  safe: number
  /** What `safe` below 0 consists of: what the bills are really short of, and what they use of the money that is kept. */
  missing: number
  usedOfKept: number
  spentToday: number
  /** A person paid something that was bought today, which may count for less than its amount, or not at all. */
  byPeople: boolean
  /** Also spent today, but not in `spentToday`: what paid the bills that were marked as paid today. */
  paidToday: number
  /** For each day that is left. */
  share: number
  /** Of today's share. Below 0 more was spent. */
  left: number
  /** `over`: today's share is used up. `keeping`: only the money that is kept isn't there in full. `short`: there isn't enough for what is needed. */
  state: 'fine' | 'over' | 'keeping' | 'short'
}

/** Its money is there to be spent. A card has none, only debt. */
const counts = (wallet: Wallet) => isInTotal(wallet) && wallet.type !== 'credit'

/** How many days ago a bill may have been paid that is marked as paid today. */
const PAID_BEFORE = 7

/**
 * What of today's spending paid the bills that were marked as paid today, so that the money for it was
 * set aside: for each bill only the expense of its category that is closest to it, and no more of that
 * than the bill. It is looked for in `expenses`, which has those of the days before and of every wallet
 * too: a bill that was paid with one of them hides nothing of what was `bought` today.
 */
function paymentsOf(bills: RecurringTemplate[], expenses: Transaction[], bought: Set<Transaction>): Map<Transaction, number> {
  const lists = new Map(bills.map(({ categoryId }) => [categoryId, [] as Transaction[]]))
  for (const tx of expenses) if (tx.type === 'expense' && !tx.recurringId) lists.get(tx.categoryId)?.push(tx)
  // From low to high, and of the same amount what was bought today first.
  for (const list of lists.values()) list.sort((a, b) => a.amount - b.amount || Number(bought.has(b)) - Number(bought.has(a)))

  const paid = new Map<Transaction, number>()
  // The highest bill first: one that was paid long ago then can't take away the payment of a higher one.
  for (const { categoryId, amount } of [...bills].sort((a, b) => b.amount - a.amount)) {
    const list = lists.get(categoryId) ?? []
    let at = firstFrom(list, amount)
    if (at > 0 && (at === list.length || amount - list[at - 1].amount < list[at].amount - amount)) at = firstFrom(list, list[at - 1].amount)
    // Each of them pays one bill.
    const [payment] = list.splice(at, 1)
    if (payment && bought.has(payment)) paid.set(payment, Math.min(payment.amount, amount))
  }
  return paid
}

/** The place of the first one with at least this amount, in a list from low to high. */
function firstFrom(list: Transaction[], amount: number): number {
  let [from, to] = [0, list.length]
  while (from < to) {
    const middle = (from + to) >> 1
    if (list[middle].amount < amount) from = middle + 1
    else to = middle
  }
  return from
}

/**
 * How much more the user owes a person by each thing that person paid today, or less by a refund (FR-11.6).
 * It goes by the order of the day, from what was owed before it: when someone who owes 30.000 pays 50.000
 * for the user, that is 20.000.
 */
function owedMoreBy(people: Wallet[], todays: Iterable<Transaction>, balances: Map<string, number>): Map<Transaction, number> {
  const days = new Map(people.map((person) => [person.id, { person, day: [] as Transaction[] }]))
  for (const tx of todays) {
    days.get(tx.walletId)?.day.push(tx)
    days.get(tx.toWalletId ?? '')?.day.push(tx)
  }
  const more = new Map<Transaction, number>()
  for (const { person, day } of days.values()) {
    let balance = day.reduce((rest, tx) => rest - changeFor(person.id, tx), balances.get(person.id) ?? 0)
    for (const tx of day.sort(oldestFirst)) {
      const before = owedTo(person, balance)
      balance += changeFor(person.id, tx)
      if (tx.walletId === person.id) more.set(tx, Math.abs(owedTo(person, balance) - before))
    }
  }
  return more
}

/**
 * "Aman dibelanjakan" (FR-4.5, PRD §6.2): the money in the wallets that count, without what is owed on
 * cards and to people, what still has to be paid or moved away before the next payday, and what the user
 * wants to keep. Money that is still to come is never counted on.
 *
 * It is shared out over the days that are left. What was bought today is added back for that, so it lowers
 * what is left of today and not the share, which changes at midnight. A bill of a schedule, also one that
 * was paid by hand and marked as paid, and a planned expense don't count as bought today: the money for
 * them was set aside before.
 *
 * What the user owes a person is taken off once (FR-11.6), so a payment to them only needs money for what is
 * more than that, and what they pay for the user only needs what is owed more by it.
 */
export function safeToSpend({ wallets, balances, txs, recurring, occurrences }: SafeInput, period: Period, today: DateKey, toKeep: number): SafeToSpend {
  const byId = new Map(wallets.map((wallet) => [wallet.id, wallet]))
  /** What a card or a person pays comes out of the same money, because they have to be paid. */
  const pays = (id: string) => {
    const wallet = byId.get(id)
    return !!wallet && !wallet.archived && (wallet.type === 'credit' || isPerson(wallet) || wallet.includeInTotal)
  }
  /** A transfer between wallets that count changes nothing, and what comes in from a person is not counted on. */
  const isGone = ({ type, toWalletId = '' }: Pick<Transaction, 'type' | 'toWalletId'>) => {
    const to = byId.get(toWalletId)
    return type === 'expense' || (type === 'transfer' && !(to && counts(to)))
  }
  /** One whose wallet is archived asks for another wallet on that date, which then has to pay. */
  const needsMoney = ({ template }: Recurring) => isGone(template) && (pays(template.walletId) || (byId.get(template.walletId)?.archived ?? true))

  const planned: Needed[] = []
  const amountsOf = ({ amount }: Pick<Transaction, 'amount'>) => ({ amount, of: amount })
  const schedules = new Map(recurring.map((schedule) => [schedule.id, schedule]))
  /** Recorded, skipped, or in the list as waiting. */
  const known = new Set<string>()
  const enteredOn = (createdAt: number) => toDateKey(new Date(createdAt))
  const markedToday: RecurringTemplate[] = []
  for (const occurrence of occurrences) {
    const { recurringId, date, status, createdAt } = occurrence
    if (date >= today) known.add(occurrenceKey(recurringId, date))
    const schedule = schedules.get(recurringId)
    if (!schedule || !needsMoney(schedule)) continue
    if (status === 'pending' && date <= period.end) planned.push({ date, ...amountsOf(schedule.template), schedule, waiting: true })
    if (isPaidByHand(occurrence) && schedule.template.type === 'expense' && enteredOn(createdAt) === today) markedToday.push(schedule.template)
  }
  for (const schedule of recurring) {
    if (schedule.paused || !needsMoney(schedule)) continue
    for (const date of occurrencesBetween(schedule, today, period.end)) {
      if (!known.has(occurrenceKey(schedule.id, date))) planned.push({ date, ...amountsOf(schedule.template), schedule, waiting: false })
    }
  }
  const todays = new Map<string, Transaction>()
  const lately: Transaction[] = []
  const since = addDays(today, -PAID_BEFORE)
  for (const tx of txs) {
    const { date } = tx
    if (date === today) todays.set(tx.id, tx)
    else if (isScheduled(tx, today)) {
      // The fee of a transfer is an expense of its own.
      if (date <= period.end && pays(tx.walletId) && isGone(tx)) planned.push({ date, ...amountsOf(tx), tx })
    } else if (date >= since) lately.push(tx)
  }
  planned.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))

  /** The balances of the people as the plans go by, from today's on. */
  const then = new Map(balances)
  /** How much more the user owes this person by it, or less. */
  const change = (person: Wallet, by: number) => {
    const before = then.get(person.id) ?? 0
    then.set(person.id, before + by)
    return owedTo(person, before + by) - owedTo(person, before)
  }
  const needs = ({ type, amount, walletId, toWalletId = '' }: RecurringTemplate | Transaction) => {
    const [from, to] = [byId.get(walletId), type === 'transfer' ? byId.get(toWalletId) : undefined]
    const byPerson = !!from && isPerson(from) && !from.archived
    const cost = byPerson ? change(from, -amount) : amount
    // It pays a debt that was taken off already: the one of a card, or as much of it as is owed to a person.
    // What one person owes the user is no money to count on, so only the rest of it pays the other one.
    if (to?.type === 'credit') return 0
    return to && isPerson(to) ? cost + change(to, byPerson ? cost : amount) : cost
  }
  const needed = planned.map((plan) => ({ ...plan, amount: needs('tx' in plan ? plan.tx : plan.schedule.template) })).filter(({ amount }) => amount > 0)

  /** Entered on an earlier day. An older version made the fee of an edited transfer anew with the time of the edit, so the transfer says when that was. */
  const wasPlanned = ({ createdAt, linkedId = '' }: Transaction) => enteredOn(todays.get(linkedId)?.createdAt ?? createdAt) < today
  const bought = new Set([...todays.values()].filter((tx) => pays(tx.walletId) && !tx.recurringId && !wasPlanned(tx)))
  const everyone = wallets.filter((wallet) => isPerson(wallet) && !wallet.archived)
  const more = owedMoreBy(everyone, todays.values(), balances)
  const taken = (tx: Transaction) => more.get(tx) ?? tx.amount
  const payments = paymentsOf(markedToday, [...lately, ...todays.values()], bought)
  const paid = (tx: Transaction) => Math.min(payments.get(tx) ?? 0, taken(tx))
  const spentToday = sumFlows([...bought].map((tx) => ({ ...tx, amount: taken(tx) - paid(tx) })), today).expense
  const paidToday = [...payments.keys()].reduce((sum, tx) => sum + paid(tx), 0)
  const byPeople = [...bought].some((tx) => tx.type === 'expense' && more.has(tx))

  const counted = wallets.filter(counts)
  const cards = wallets.filter((wallet) => wallet.type === 'credit' && !wallet.archived)
  const balance = counted.reduce((sum, { id }) => sum + (balances.get(id) ?? 0), 0)
  const debt = totalCreditDebt(wallets, balances)
  const people = everyone.map((person) => ({ person, owed: owedTo(person, balances.get(person.id) ?? 0) }))
  const owed = people.reduce((sum, person) => sum + person.owed, 0)
  const safe = needed.reduce((rest, { amount }) => rest - amount, balance - debt - owed - toKeep)
  const daysLeft = daysRemaining(period, today)
  const share = Math.max(0, Math.floor((safe + spentToday) / daysLeft))
  const left = share - spentToday
  const missing = Math.max(0, -safe - toKeep)
  const usedOfKept = Math.max(0, -safe) - missing
  const state = missing ? 'short' : usedOfKept ? 'keeping' : left < 0 ? 'over' : 'fine'
  return { until: period.end, daysLeft, wallets: counted, balance, cards, debt, people, needed, toKeep, safe, missing, usedOfKept, spentToday, byPeople, paidToday, share, left, state }
}
