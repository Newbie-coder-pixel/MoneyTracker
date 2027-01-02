import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../db/schema'
import { archiveBlocker, canDeleteWallet } from '../../db/wallets'
import { useToday } from '../../hooks/useToday'
import { computeBalances } from '../../lib/balance'
import { cardStatement } from '../../lib/creditCard'
import { compareNewestFirst } from '../../lib/filter'
import { isPerson } from '../../lib/people'

/** How many transactions such a page shows; Riwayat has the rest. */
const RECENT = 10

/**
 * What the page of a wallet shows, or that of a `person` (FR-11.3). Undefined until it is read, and null
 * when there is none with this id: each of the two pages only opens its own kind.
 */
export function useWalletPage(id: string, person: boolean) {
  const today = useToday()
  return useLiveQuery(async () => {
    const [wallets, txs] = await Promise.all([db.wallets.toArray(), db.transactions.toArray()])
    const wallet = wallets.find((w) => w.id === id)
    if (!wallet || isPerson(wallet) !== person) return null
    const own = txs.filter((tx) => tx.walletId === id || tx.toWalletId === id).sort(compareNewestFirst)
    return {
      wallet,
      balance: computeBalances(wallets, txs, today).get(id) ?? 0,
      recent: own.slice(0, RECENT),
      count: own.length,
      statement: wallet.type === 'credit' ? cardStatement(wallet, txs, today) : null,
      blocker: wallet.archived ? null : await archiveBlocker(id, today),
      deletable: await canDeleteWallet(id),
    }
  }, [id, person, today])
}

export type WalletPage = NonNullable<ReturnType<typeof useWalletPage>>
