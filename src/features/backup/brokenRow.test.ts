import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { exportBackup } from '../../db/backup'
import { db } from '../../db/schema'
import { ensureSeeded } from '../../db/seed'
import { saveTransaction } from '../../db/transactions'
import type { BackupTable, BrokenRow } from '../../lib/backup'
import { moneyFor } from '../../lib/money'
import { brokenRowLabel, brokenRowPath } from './brokenRow'

const broken = (table: BackupTable, row: unknown): BrokenRow => ({ table, index: 6, field: 'content', row })

describe('brokenRowLabel', () => {
  const label = (row: BrokenRow) => brokenRowLabel(row, moneyFor(false))

  it('names a row by its date, amount and name', () => {
    expect(label(broken('transactions', { id: 't', date: '2026-12-10', amount: 25_000, note: 'Kopi' }))).toBe('10 Des 2026 • Rp 25.000 • Kopi')
    expect(label(broken('recurring', { name: 'Kos', template: { amount: 1_500_000 } }))).toBe('Rp 1.500.000 • Kos')
    expect(label(broken('budgets', { period: '2026-12', amount: 900_000 }))).toBe('2026-12 • Rp 900.000')
    expect(label(broken('wallets', { name: 'BCA' }))).toBe('BCA')
  })

  it('shows a broken date or amount as it is stored, and survives a row without any', () => {
    expect(label(broken('transactions', { date: '12026-01-10', amount: '25000', note: '' }))).toBe('12026-01-10 • 25000')
    expect(label(broken('transactions', { date: null, amount: Number.NaN }))).toBe('NaN')
    expect(label(broken('reminders', { date: {} }))).toBe('#7')
    expect(label(broken('settings', null))).toBe('#7')
  })

  it('says with the eye closed that there is an amount, but not which', () => {
    const hidden = (row: unknown) => brokenRowLabel(broken('transactions', row), moneyFor(true))
    expect(hidden({ date: '2026-12-10', amount: 25_000, note: 'Kopi' })).toBe('10 Des 2026 • Rp •••••• • Kopi')
    expect(hidden({ date: '2026-12-10', amount: '25000', note: 'Kopi' })).toBe('10 Des 2026 • Rp •••••• • Kopi')
    expect(hidden({ date: '2026-12-10', note: 'Kopi' })).toBe('10 Des 2026 • Kopi')
  })
})

describe('brokenRowPath', () => {
  it('links to the screen where a row can be corrected, if there is one', async () => {
    expect(await brokenRowPath(broken('transactions', { id: 'a b' }))).toBe('?edit=a%20b')
    expect(await brokenRowPath(broken('wallets', { id: 'w' }))).toBe('/lainnya/dompet/w/ubah')
    expect(await brokenRowPath(broken('wallets', { id: 'p', type: 'person' }))).toBe('/lainnya/utang/p/ubah')
    expect(await brokenRowPath(broken('recurringOccurrences', { id: 'o' }))).toBeUndefined()
  })

  it('opens the transfer of an admin fee: saved on its own, the fee would come loose from it', async () => {
    await ensureSeeded()
    await db.wallets.add({ ...(await db.wallets.toArray())[0], id: 'bank', name: 'BCA', type: 'bank' })
    const transfer = { type: 'transfer', amount: 500_000, walletId: 'bank', toWalletId: 'wallet-cash', date: '2026-12-10', time: '10:00', note: '', adminFee: 2_500 } as const
    const { id } = await saveTransaction(transfer)
    await db.transactions.where('linkedId').equals(id).modify({ date: '12026-12-10' })

    const check = await exportBackup()
    if (check.ok || !check.broken) throw new Error('The fee should be broken')
    expect(check.broken.row).toMatchObject({ linkedId: id, amount: 2_500 })
    expect(await brokenRowPath(check.broken)).toBe(`?edit=${id}`)
    // Saving what opens there corrects the fee too, and it is still charged once.
    await saveTransaction(transfer, id)
    expect((await exportBackup()).ok).toBe(true)
    expect(await db.transactions.where('type').equals('expense').toArray()).toMatchObject([{ linkedId: id, amount: 2_500 }])
  })

  it('opens a fee itself when its transfer is gone or the link is the broken part', async () => {
    expect(await brokenRowPath(broken('transactions', { id: 'fee', linkedId: 'gone' }))).toBe('?edit=fee')
    expect(await brokenRowPath(broken('transactions', { id: 'fee', linkedId: 7 }))).toBe('?edit=fee')
    expect(await brokenRowPath(broken('transactions', { id: 'fee', linkedId: {} }))).toBe('?edit=fee')
  })
})
