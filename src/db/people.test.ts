import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computeBalances, totalBalance } from '../lib/balance'
import { monthPeriodOf } from '../lib/period'
import { summarizeRange } from '../lib/periodSummary'
import { MIN_DATE } from '../lib/validation'
import { db } from './schema'
import { CASH_WALLET_ID, ensureSeeded } from './seed'
import { getSettings } from './settings'
import { deleteTransaction, overpaidByCopy, restoreTransactions, saveTransaction, type TransactionDraft } from './transactions'
import type { Wallet } from './types'
import { archiveBlocker, archiveWallet, deleteWallet, saveWallet, unarchiveWallet, type WalletDraft } from './wallets'

const TODAY = '2026-12-20'

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date(`${TODAY}T12:00:00`), toFake: ['Date'] })
  await Promise.all(db.tables.map((table) => table.clear()))
  await ensureSeeded()
  await db.wallets.add({ ...(await db.wallets.get(CASH_WALLET_ID))!, id: 'bca', name: 'BCA', type: 'bank', initialBalance: 1_000_000, initialDate: '2026-12-01', order: 2 })
})
afterEach(() => vi.useRealTimers())

const person = (name: string, over: Partial<WalletDraft> = {}, id?: string) =>
  saveWallet({ name, type: 'person', color: '#7c3aed', icon: 'hand-coins', initialBalance: 0, initialDate: TODAY, includeInTotal: false, ...over }, id)
const record = (draft: Partial<TransactionDraft>, id?: string) =>
  saveTransaction({ type: 'transfer', amount: 1, walletId: 'bca', date: TODAY, time: '12:00', note: '', ...draft }, id)
const lend = (to: string, amount: number, over: Partial<TransactionDraft> = {}) => record({ toWalletId: to, amount, ...over })
const payBack = (from: string, amount: number) => record({ walletId: from, toWalletId: 'bca', amount })
const spend = (walletId: string, amount: number, note: string, over: Partial<TransactionDraft> = {}) => record({ type: 'expense', walletId, amount, note, categoryId: 'cat-food', ...over })

/** What the screens say: the balance of every wallet by its name, the total, and the flows of this month. */
async function look() {
  const [wallets, txs] = await Promise.all([db.wallets.toArray(), db.transactions.toArray()])
  const balances = computeBalances(wallets, txs, TODAY)
  const { income, expense } = summarizeRange(wallets, txs, monthPeriodOf(TODAY, 1), TODAY)
  return { ...Object.fromEntries(wallets.map((w) => [w.name, balances.get(w.id)])), total: totalBalance(wallets, balances), income, expense }
}

describe('utang piutang (FR-11)', () => {
  it('lends, gets a part back, has lunch paid by someone else and lets the rest off (example of the user)', async () => {
    const [riski, dina] = [await person('Riski'), await person('Dina')]
    await lend(riski, 300_000)
    expect(await look()).toMatchObject({ BCA: 700_000, Riski: 300_000, total: 700_000, income: 0, expense: 0 })
    await payBack(riski, 100_000)
    await spend(dina, 50_000, 'Makan siang')
    const { id } = await spend(riski, 200_000, 'Diikhlaskan', { categoryId: 'cat-other-expense' })
    const after = { Cash: 0, BCA: 800_000, Riski: 0, Dina: -50_000, total: 800_000, income: 0, expense: 250_000 }
    expect(await look()).toEqual(after)

    // Undoing one of them puts it back exactly.
    const removed = await deleteTransaction(id)
    expect(await look()).toMatchObject({ Riski: 200_000, total: 800_000, expense: 50_000 })
    await restoreTransactions(removed)
    expect(await look()).toEqual(after)
  })

  it('are no money of the user: not in the total, not a wallet that is left, and not the last one used', async () => {
    // A crafted file can say what it likes.
    const riski = await person('Riski', { includeInTotal: true })
    expect(await db.wallets.get(riski)).toMatchObject({ includeInTotal: false, archived: false })
    await db.wallets.update(riski, { includeInTotal: true })
    await lend(riski, 300_000)
    expect((await getSettings()).lastWalletId).toBe('bca')
    await payBack(riski, 100_000)
    await spend(riski, 50_000, 'Makan siang')
    expect((await getSettings()).lastWalletId).toBe('bca')
    expect(await look()).toMatchObject({ BCA: 800_000, Riski: 150_000, total: 800_000, expense: 50_000 })

    await archiveWallet(CASH_WALLET_ID)
    expect(await archiveBlocker('bca')).toBe('Minimal harus ada satu dompet aktif')
    await expect(deleteWallet('bca')).rejects.toThrow()
  })

  it('has no date that leaves older transactions out, when nobody owed anything yet', async () => {
    const { id } = await spend('bca', 400_000, 'Bayar kos dulu ke Riski', { date: '2026-12-03' })
    expect(await look()).toMatchObject({ BCA: 600_000, expense: 400_000 })
    const riski = await person('Riski')
    expect(await db.wallets.get(riski)).toMatchObject({ initialBalance: 0, initialDate: MIN_DATE })
    await lend(riski, 400_000, { date: '2026-12-03' })
    await deleteTransaction(id)
    expect(await look()).toMatchObject({ BCA: 600_000, Riski: 400_000, expense: 0 })
  })

  it('takes the old expense itself as well, when that is changed into a transfer', async () => {
    const riski = await person('Riski')
    const { id } = await spend('bca', 400_000, 'Bayar kos dulu ke Riski', { date: '2026-12-03' })
    await lend(riski, 400_000, { date: '2026-12-03', note: 'Bayar kos dulu ke Riski' })
    await deleteTransaction((await db.transactions.where('toWalletId').equals(riski).first())!.id)
    await record({ type: 'transfer', amount: 400_000, toWalletId: riski, date: '2026-12-03', note: 'Bayar kos dulu ke Riski' }, id)
    expect(await look()).toMatchObject({ BCA: 600_000, Riski: 400_000, income: 0, expense: 0 })
  })

  it('starts at its date with what was owed already, like a wallet, and loses the date with the amount', async () => {
    const riski = await person('Riski', { initialBalance: 250_000, initialDate: '2026-12-10' })
    await lend(riski, 400_000, { date: '2026-12-09' })
    await lend(riski, 30_000, { date: '2026-12-10' })
    expect(await look()).toMatchObject({ Riski: 280_000, BCA: 570_000 })
    await expect(person('Dina', { initialBalance: -5_000, initialDate: '2026-12-21' })).rejects.toThrow('Tanggal ini tidak boleh setelah hari ini.')
    await expect(person('Dina', { initialBalance: NaN })).rejects.toThrow('angka bulat')
    // It was a mistake: nobody owed anything. Then all of them count again.
    await person('Riski', { initialBalance: 0, initialDate: '2026-12-10' }, riski)
    expect(await db.wallets.get(riski)).toMatchObject({ initialDate: MIN_DATE })
    expect(await look()).toMatchObject({ Riski: 430_000 })
    // A date that was chosen before that answer is not in the form any more, so it can't be wrong either.
    await person('Riski', { initialBalance: 0, initialDate: '2027-12-10' }, riski)
    expect(await db.wallets.get(riski)).toMatchObject({ initialDate: MIN_DATE })
  })

  it('are asked about before a copy pays more than is owed (FR-1.7, FR-11.5)', async () => {
    const riski = await person('Riski')
    const loan = await lend(riski, 300_000, { date: '2026-12-03' })
    const { id } = await payBack(riski, 200_000)
    const asks = async (of: string) => (await overpaidByCopy(of)).map((o) => [o.person.name, o.before, o.after])
    expect(await asks(id)).toEqual([['Riski', 100_000, -100_000]])
    const rest = await record({ walletId: riski, toWalletId: 'bca', amount: 97_500, adminFee: 2_500 })
    // With its admin fee, which Riski pays too.
    expect(await asks(rest.id)).toEqual([['Riski', 0, -100_000]])
    // The same loan again is a new one, and nothing else has to do with people.
    for (const { id: other } of [loan, await spend('bca', 5_000, 'Kopi')]) expect(await asks(other)).toEqual([])
    expect(await asks('gone')).toEqual([])
    // An archived one is refused, so there is nothing to ask.
    await archiveWallet(riski)
    expect(await asks(rest.id)).toEqual([])
  })

  it('can be renamed, and has a name', async () => {
    const riski = await person('  Riski ')
    await person('Riski Kantor', { payLater: true }, riski)
    expect(await db.wallets.get(riski)).toMatchObject({ name: 'Riski Kantor', payLater: true })
    await expect(person('  ')).rejects.toThrow('Tulis namanya dulu')
    expect((await db.wallets.toArray()).filter((w) => w.type === 'person')).toHaveLength(1)
    // "Bayar nanti" is for people, and a limit for cards.
    const { initialDate, id, ...wallet } = (await db.wallets.get('bca')) as Wallet
    await saveWallet({ ...wallet, initialDate, payLater: true }, id)
    expect((await db.wallets.get('bca'))?.payLater).toBeUndefined()
  })

  it('can be archived at 0 only, and deleted without transactions only', async () => {
    const [riski, dina] = [await person('Riski'), await person('Dina')]
    await archiveWallet(CASH_WALLET_ID)
    await lend(riski, 300_000)
    expect(await archiveBlocker(riski)).toBe('Belum lunas. Catat pembayarannya atau ikhlaskan dulu sebelum diarsipkan.')
    await expect(deleteWallet(riski)).rejects.toThrow('arsipkan saja')
    await payBack(riski, 300_000)
    await record({ walletId: riski, toWalletId: 'bca', amount: 5_000, date: '2026-12-28' })
    expect(await archiveBlocker(riski)).toBe('Masih ada transaksi terjadwal (28 Des) dengan Riski. Ubah atau hapus dulu.')
    await deleteTransaction((await db.transactions.where('date').equals('2026-12-28').first())!.id)
    await archiveWallet(riski)
    await expect(lend(riski, 1_000)).rejects.toThrow('Riski sudah diarsipkan')
    await unarchiveWallet(riski)
    await lend(riski, 1_000)

    await deleteWallet(dina)
    expect((await db.wallets.toArray()).map((w) => w.name).sort()).toEqual(['BCA', 'Cash', 'Riski'])
  })
})
