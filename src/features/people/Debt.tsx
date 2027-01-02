import type { ReactNode } from 'react'
import type { Wallet } from '../../db/types'
import { useMoney } from '../../hooks/useMoney'
import { rich } from '../../i18n/rich'
import { debtTemplate } from '../../lib/people'

/** How much is owed. What the user owes is red. */
export function DebtAmount({ balance }: { balance: number }) {
  const money = useMoney()
  return <b className={`font-semibold whitespace-nowrap ${balance < 0 && !money.hidden ? 'text-expense' : 'text-text'}`}>{money.rupiah(Math.abs(balance))}</b>
}

/** "Riski berutang ke kamu Rp 300.000", with the name and the amount standing out; `amount` is null where that is shown by itself. */
export function Debt({ person, balance, amount = <DebtAmount balance={balance} /> }: { person: Pick<Wallet, 'name'>; balance: number; amount?: ReactNode }) {
  const money = useMoney()
  return rich(debtTemplate(balance, money.hidden), { name: <b className="font-semibold wrap-anywhere text-text">{person.name}</b>, amount })
}
