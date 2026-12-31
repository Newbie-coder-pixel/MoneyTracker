import type { DateKey, Recurring, Transaction, Wallet } from '../db/types'
import { cardStatement, type CardStatement } from './creditCard'
import { addDays } from './dates'
import { occurrencesBetween } from './recurring'

export interface UpcomingBill {
  /** `recurring:<id>:<date>` or `credit:<walletId>:<due date>` — stable key for reminders. */
  key: string
  kind: 'recurring' | 'credit'
  refId: string
  name: string
  date: DateKey
  amount: number
  /** Cards only: the due date has passed. It stays listed until it is paid. */
  overdue: boolean
  /** Cards only: the unpaid part of the previous statement; what the new one added is a bill of its own. */
  carriedOver: boolean
}

export interface BillInput {
  recurring: Recurring[]
  /** `${recurringId}:${date}` for occurrences already done or skipped. */
  handled: Set<string>
  cards: Wallet[]
  txs: Pick<Transaction, 'type' | 'amount' | 'walletId' | 'toWalletId' | 'categoryId' | 'date'>[]
}

/** The latest statement of every active card that still has something to pay. */
function openStatements({ cards, txs }: BillInput, today: DateKey): { card: Wallet; statement: CardStatement }[] {
  // Every card gets its own transactions only: going through all of them for each card takes seconds once there are many of both.
  const active = cards.filter((card) => card.type === 'credit' && !card.archived)
  const own = new Map(active.map((card) => [card.id, [] as BillInput['txs']]))
  for (const tx of txs) {
    own.get(tx.walletId)?.push(tx)
    if (tx.toWalletId && tx.toWalletId !== tx.walletId) own.get(tx.toWalletId)?.push(tx)
  }
  return active.flatMap((card) => {
    const statement = cardStatement(card, own.get(card.id) ?? [], today)
    return statement && !statement.paid ? [{ card, statement }] : []
  })
}

const byDate = (a: { date: DateKey }, b: { date: DateKey }) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)

/**
 * Bills due in [today, today + days − 1]: expense schedules not yet recorded or
 * skipped, and unpaid credit-card statements (FR-4.1, FR-8.1 b/c). A card bill that
 * is overdue stays in the list, first, however long ago it was due.
 */
export function upcomingBills(input: BillInput, today: DateKey, days: number): UpcomingBill[] {
  const end = addDays(today, days - 1)
  const bills: UpcomingBill[] = []

  for (const r of input.recurring) {
    if (r.paused || r.template.type !== 'expense') continue
    for (const date of occurrencesBetween(r, today, end)) {
      if (input.handled.has(`${r.id}:${date}`)) continue
      bills.push({
        key: `recurring:${r.id}:${date}`,
        kind: 'recurring',
        refId: r.id,
        name: r.name,
        date,
        amount: r.template.amount,
        overdue: false,
        carriedOver: false,
      })
    }
  }

  for (const { card, statement } of openStatements(input, today)) {
    const parts = [
      { date: statement.carriedOverDueDate, amount: statement.carriedOver, carriedOver: true },
      { date: statement.dueDate, amount: statement.newCharges, carriedOver: false },
    ]
    for (const part of parts) {
      if (part.amount === 0 || part.date > end) continue
      bills.push({ key: `credit:${card.id}:${part.date}`, kind: 'credit', refId: card.id, name: card.name, ...part, overdue: part.date < today })
    }
  }

  return bills.sort(byDate)
}

/**
 * What the push server gets to remind about (FR-8.5): dates still to come and their kind,
 * never names or amounts. A card's current due date counts while any of its bill is unpaid,
 * also when all of it was carried over; overdue bills are left to the reminder center.
 */
export function dueDatesForPush(input: BillInput, today: DateKey, days: number): { date: DateKey; kind: 'bill' | 'credit' }[] {
  const end = addDays(today, days - 1)
  const bills = upcomingBills({ ...input, cards: [] }, today, days).map(({ date }) => ({ date, kind: 'bill' as const }))
  const cards = openStatements(input, today)
    .flatMap(({ statement }) => (statement.carriedOver ? [statement.carriedOverDueDate, statement.dueDate] : [statement.dueDate]))
    .map((date) => ({ date, kind: 'credit' as const }))
  return [...bills, ...cards].filter(({ date }) => date >= today && date <= end).sort(byDate)
}
