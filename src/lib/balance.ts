import type { DateKey, Transaction, Wallet } from '../db/types'
import { maxKey } from './dates'
import { oldestFirst } from './filter'
import { isInTotal, isPerson } from './people'

type BalanceTx = Pick<Transaction, 'type' | 'amount' | 'walletId' | 'toWalletId' | 'date'>
type BalanceWallet = Pick<Wallet, 'id' | 'initialBalance' | 'initialDate'>

/**
 * Whether something dated `date` is part of the wallet's balance at the end of `asOf`:
 * not before the opening balance (FR-3.10), which already reflects it, and not later
 * than `asOf` (a "Terjadwal" transaction waits for its date, FR-1.10).
 */
export function countsInBalance(wallet: Pick<Wallet, 'initialDate'>, date: DateKey, asOf: DateKey): boolean {
  return date >= wallet.initialDate && date <= asOf
}

/** What a transaction does to the balance of a wallet: what goes in, or below 0 what goes out. */
export function changeFor(walletId: string, { type, amount, walletId: from, toWalletId }: BalanceTx): number {
  switch (type) {
    case 'expense':
      return from === walletId ? -amount : 0
    case 'income':
    case 'refund':
    case 'adjustment': // signed delta
      return from === walletId ? amount : 0
    case 'transfer':
      return (toWalletId === walletId ? amount : 0) - (from === walletId ? amount : 0)
    default:
      return 0
  }
}

/**
 * Wallet balances at the end of `asOf` (pass today for the current ones), derived from
 * transactions — never stored (FR-3.3, PRD §6.2):
 * initial + income + refund + transfer in + adjustment − expense − transfer out.
 */
export function computeBalances(wallets: BalanceWallet[], txs: BalanceTx[], asOf: DateKey): Map<string, number> {
  const byId = new Map(wallets.map((w) => [w.id, w]))
  const balances = new Map(wallets.map((w) => [w.id, w.initialBalance]))

  const apply = (walletId: string | undefined, tx: BalanceTx) => {
    if (!walletId) return
    const wallet = byId.get(walletId)
    if (!wallet || !countsInBalance(wallet, tx.date, asOf)) return
    balances.set(walletId, (balances.get(walletId) ?? 0) + changeFor(walletId, tx))
  }

  for (const tx of txs) {
    apply(tx.walletId, tx)
    if (tx.toWalletId !== tx.walletId) apply(tx.toWalletId, tx)
  }
  return balances
}

export interface BalanceWarning<W> {
  wallet: W
  /** Its balance once the transaction is saved. */
  balance: number
  /** `negative`: a wallet below 0 that is no card and no person (FR-3.9). `archived`: an archived wallet that isn't empty (FR-3.8). */
  kind: 'negative' | 'archived'
}

/**
 * What to say before a transaction is saved, for every wallet it touches; one warning per wallet.
 * `original` is what is stored now (empty for a new one) and `next` what is about to be, each with
 * its admin fee. The original is undone completely first, whatever its type, wallets and date, so
 * a wallet the edit only takes money out of is named too.
 */
export function balanceWarnings<W extends BalanceWallet & Pick<Wallet, 'type' | 'archived'>>(
  wallets: W[],
  balances: Map<string, number>,
  original: BalanceTx[],
  next: BalanceTx[],
  today: DateKey,
): BalanceWarning<W>[] {
  const touched = new Set([...original, ...next].flatMap((tx) => [tx.walletId, tx.toWalletId]))
  // Starting from 0, a balance is just what these transactions add to it or take from it.
  const empty = wallets.filter((w) => touched.has(w.id)).map((w) => ({ ...w, initialBalance: 0 }))
  const undo = computeBalances(empty, original, today)
  const add = computeBalances(empty, next, today)
  const addLater = computeBalances(empty, next, next.reduce((day, tx) => maxKey(day, tx.date), today))

  return wallets.flatMap((wallet): BalanceWarning<W>[] => {
    if (!touched.has(wallet.id)) return []
    const now = balances.get(wallet.id) ?? 0
    const without = now - (undo.get(wallet.id) ?? 0)
    const balance = without + (add.get(wallet.id) ?? 0)
    if (wallet.archived) {
      // Nothing else goes into an archived wallet, so a "Terjadwal" transaction counts as well.
      const left = balance || without + (addLater.get(wallet.id) ?? 0)
      return left === 0 ? [] : [{ wallet, balance: left, kind: 'archived' }]
    }
    // Money coming into a wallet that was below 0 already is nothing to warn about.
    const losesMoney = balance < without || balance < now
    return wallet.type !== 'credit' && !isPerson(wallet) && balance < 0 && losesMoney ? [{ wallet, balance, kind: 'negative' }] : []
  })
}

/** Someone who gets or pays more than was still owed. That may be saved, as long as the form says so (FR-11.5). */
export interface Overpaid<W> {
  person: W
  /** Their balance without this transaction, and with it. */
  before: number
  after: number
  /** Only together with the "Terjadwal" transactions that come after it. */
  planned: boolean
}

/**
 * The people for whom it turns around who owes whom when `next` is saved: as something new, in place of the
 * stored `original`, or as a copy of that one. It comes with its admin fee, which whoever sends the money pays
 * too. What is owed is what it is today, or on the day of `next` when that is still to come.
 *
 * With a stored one it is about who owed whom when that was entered, and about what the change does to what is
 * owed now. A loan that was paid back since would look like a payment otherwise, just by being opened. A copy is
 * something new, so that only counts for it when nothing is owed now.
 */
export function overpaid<W extends BalanceWallet & Pick<Wallet, 'type'>>(
  wallets: W[],
  txs: Transaction[],
  next: BalanceTx[],
  today: DateKey,
  original?: Transaction,
  isCopy = false,
): Overpaid<W>[] {
  const isStored = (tx: Transaction) => !!original && (tx.id === original.id || tx.linkedId === original.id)
  const involved = [...txs.filter(isStored), ...next]
  const people = wallets.filter((w) => isPerson(w) && involved.some((tx) => changeFor(w.id, tx) !== 0))
  if (!people.length) return []
  const others = txs.filter((tx) => !isStored(tx))
  // A schedule writes 00:00, whatever the hour, so on the same day it goes by when they were recorded.
  const isEarlier = (tx: Transaction, than: Transaction) =>
    tx.date === than.date && (tx.recurringId || than.recurringId) ? tx.createdAt < than.createdAt : oldestFirst(tx, than) < 0
  const earlier = others.filter((tx) => original && isEarlier(tx, original))
  const afterwards = [...(isCopy ? txs : others), ...next]
  const day = next.reduce((latest, tx) => maxKey(latest, tx.date), today)
  const last = afterwards.reduce((latest, tx) => maxKey(latest, tx.date), day)

  return people.flatMap((person): Overpaid<W>[] => {
    const owed = (list: BalanceTx[], date: DateKey) => computeBalances([person], list, date).get(person.id) ?? 0
    const without = owed(others, day)
    const now = owed(txs, day)
    const isIn = now !== without
    // Who is only now named as the one who paid for something isn't paying anything back.
    if (original && !isIn && next[0]?.type !== 'transfer') return []
    /** Above 0 when the person is the one who owed, and below 0 when it was the user. */
    const debtor = (isCopy && now) || (isIn ? owed(earlier, day) || now - without : without)
    const pays = (owed(afterwards, day) - now) * debtor < 0
    const turns = (date: DateKey) => {
      const after = owed(afterwards, date)
      return after * debtor < 0 && (isIn ? owed(txs, date) * debtor >= 0 : pays) ? after : 0
    }
    const before = isCopy ? now : without
    const after = turns(day)
    if (after) return [{ person, before, after, planned: false }]
    const later = turns(last)
    return later ? [{ person, before, after: later, planned: true }] : []
  })
}

/** What `tx` does to what is owed with the people on either side of it, on top of the `balances` of today. */
export function debtChanges<W extends BalanceWallet>(people: Map<string, W>, balances: Map<string, number>, tx: BalanceTx, today: DateKey): { person: W; before: number; after: number }[] {
  return [tx.walletId, tx.toWalletId ?? ''].flatMap((id) => {
    const person = people.get(id)
    if (!person || !countsInBalance(person, tx.date, today)) return []
    const before = balances.get(id) ?? 0
    return [{ person, before, after: before + changeFor(id, tx) }]
  })
}

type TotalWallet = Pick<Wallet, 'id' | 'type' | 'includeInTotal' | 'archived'>

/** Sum of active wallets marked "include in total"; negative credit balances reduce it (PRD §6.2). */
export function totalBalance(wallets: TotalWallet[], balances: Map<string, number>): number {
  return wallets
    .filter(isInTotal)
    .reduce((sum, w) => sum + (balances.get(w.id) ?? 0), 0)
}

/** Total credit-card debt as a positive number, shown separately on Beranda. */
export function totalCreditDebt(wallets: TotalWallet[], balances: Map<string, number>): number {
  return wallets
    .filter((w) => w.type === 'credit' && !w.archived)
    .reduce((sum, w) => sum + Math.max(0, -(balances.get(w.id) ?? 0)), 0)
}

/** The signed adjustment needed so the app matches the real balance (FR-3.4). */
export function adjustmentFor(current: number, actual: number): number {
  return actual - current
}
