import type { TransactionType, Wallet } from '../../db/types'
import { isPerson } from '../../lib/people'
import type { AddKind } from './addSheetParam'

export interface AskedWallets {
  lastUsed?: string
  /** What the screen that opens the form asks for, such as a card that gets paid. */
  from?: string
  to?: string
}

/**
 * The wallets a new transaction starts with. A person is only one of them when a screen asks for that,
 * never by themselves (FR-11.4). Undefined when there is nothing to choose, and the two are never the same.
 */
export function defaultWallets(wallets: Wallet[], { lastUsed, from, to }: AskedWallets): { from?: string; to?: string } {
  const active = wallets.filter((w) => !w.archived)
  const own = active.filter((w) => !isPerson(w))
  const asked = (id?: string) => active.find((w) => w.id === id)
  const last = own.find((w) => w.id === lastUsed) ?? own[0]
  const source = asked(from) ?? last
  const destination = asked(to) ?? (isPerson(source) ? last : own.find((w) => w !== source))
  // Paying the card that was used last is done with another wallet.
  const payer = source && source === destination ? own.find((w) => w !== destination && w.type !== 'credit') : source
  return { from: payer?.id, to: destination?.id }
}

/** The wallets of an entry, and the type it had when they were chosen. */
export interface ChosenWallets {
  kind: AddKind
  from: string
  to?: string
}

/**
 * The wallets for when the type is changed. Everything stays as it was chosen, except for a person who pays or
 * sends the money: income never comes in through one, and a new entry of another type doesn't start with one
 * (FR-11.4). Then it is the user's own wallet on the other side of the transfer, or the one that was used last.
 * What was chosen isn't lost: with its own type it is back.
 */
export function walletsFor(
  kind: AddKind,
  chosen: ChosenWallets,
  wallets: Wallet[],
  { isStored, lastUsed }: { isStored?: boolean; lastUsed?: string },
): Pick<ChosenWallets, 'from' | 'to'> {
  const find = (id?: string) => wallets.find((w) => w.id === id)
  if (kind === chosen.kind || !isPerson(find(chosen.from)) || (isStored && kind !== 'income')) return chosen
  const other = chosen.kind === 'transfer' ? find(chosen.to) : undefined
  const mine = isPerson(other) ? undefined : other?.id
  const own = defaultWallets(wallets, { lastUsed, from: mine })
  return { from: mine ?? own.from ?? '', to: own.to }
}

/**
 * The wallets to choose from, with the people after them. Money comes in through a person only when they let
 * the user off, which has a button of its own (FR-11.3b). What is `used` already stays, also when it is archived.
 */
export function offeredWallets(wallets: Wallet[], type: TransactionType, used: (string | undefined)[] = []): Wallet[] {
  const withPeople = type === 'expense' || type === 'transfer'
  const offered = wallets.filter((w) => used.includes(w.id) || (!w.archived && (withPeople || !isPerson(w))))
  return [...offered.filter((w) => !isPerson(w)), ...offered.filter(isPerson)]
}
