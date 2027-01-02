import type { Option } from '../../components/SelectField'
import type { Wallet } from '../../db/types'
import type { Money } from '../../lib/money'
import { debtDetail, isPerson } from '../../lib/people'

type Shown = Pick<Option<string>, 'detail' | 'below'>

/**
 * The choices of a list of wallets: the user's own first, then the people under a heading of their own
 * (FR-11.4). `shown` is what each row says besides the name.
 */
export function walletOptions(wallets: Wallet[], peopleHeading: string, shown: (wallet: Wallet) => Shown = () => ({})): Option<string>[] {
  const option = (w: Wallet) => ({ value: w.id, label: w.name, color: w.color, ...shown(w) })
  return [...wallets.filter((w) => !isPerson(w)).map(option), ...wallets.filter(isPerson).map((w) => ({ ...option(w), group: peopleHeading }))]
}

/** The balance of a wallet, and who owes whom for a person. */
export function balanceShown(balances: Map<string, number> | undefined, money: Money): (wallet: Wallet) => Shown {
  return (wallet) => {
    const balance = balances?.get(wallet.id) ?? 0
    return isPerson(wallet) ? { below: debtDetail(balance, money) } : { detail: money.rupiah(balance) }
  }
}
