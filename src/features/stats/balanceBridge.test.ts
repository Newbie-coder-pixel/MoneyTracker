import { describe, expect, it } from 'vitest'
import type { Transaction, Wallet } from '../../db/types'
import { monthPeriodByKey } from '../../lib/period'
import { balanceBridge } from './balanceBridge'

const wallet = { id: 'w', type: 'ewallet', initialBalance: 0, initialDate: '2026-10-01', includeInTotal: true, archived: false } as Wallet
const tx = (date: string, type: Transaction['type'], amount: number) => ({ date, type, amount, walletId: 'w' })
const december = monthPeriodByKey('2026-11', 30) // 30 Nov – 29 Des

describe('balanceBridge', () => {
  it('carries a shortfall from before payday into the period, and the salary covers it', () => {
    const txs = [tx('2026-11-10', 'expense', 1_355_822), tx('2026-11-30', 'income', 5_500_000), tx('2026-12-01', 'expense', 1_009_360)]
    const bridge = balanceBridge([wallet], txs, december, 5_500_000 - 1_009_360)
    expect(bridge).toEqual({ opening: -1_355_822, net: 4_490_640, other: 0, closing: 3_134_818, homeTotal: 3_134_818 })
  })

  it('puts a Sesuaikan Saldo in "other" so the rows still add up', () => {
    const txs = [tx('2026-12-01', 'income', 100), tx('2026-12-02', 'adjustment', -30)]
    const bridge = balanceBridge([wallet], txs, december, 100)
    expect(bridge.opening + bridge.net + bridge.other).toBe(bridge.closing)
    expect(bridge.other).toBe(-30)
  })
})
