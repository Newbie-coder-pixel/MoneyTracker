import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { transactionsToCsv } from '../lib/csv'
import { todayKey } from '../lib/dates'
import { NoteMissingError, ValidationError } from '../lib/validation'
import { exportBackup, readAllData } from './backup'
import { processRecurring, saveRecurring } from './recurring'
import { applyRestore, planRestore, type RestoreMode } from './restore'
import { db } from './schema'
import { CASH_WALLET_ID, ensureSeeded } from './seed'
import { deleteTransaction, duplicateTransaction, restoreTransactions, saveTransaction, type TransactionDraft } from './transactions'
import type { Transaction } from './types'

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
  await ensureSeeded()
  await db.wallets.add({ ...(await db.wallets.get(CASH_WALLET_ID))!, id: 'bca', name: 'BCA', initialBalance: 1_000_000 })
})

const draft: TransactionDraft = { type: 'expense', amount: 25_000, categoryId: 'cat-food', walletId: CASH_WALLET_ID, date: todayKey(), time: '12:00', note: 'Makan siang' }
const income = { type: 'income', categoryId: 'cat-salary' } as const
const refund = { type: 'refund' } as const
const transfer = { type: 'transfer', toWalletId: 'bca' } as const

/** A transaction as an older version stored it: without a note. */
const old: Transaction = { id: 'old', type: 'expense', amount: 40_000, categoryId: 'cat-food', walletId: CASH_WALLET_ID, date: '2026-08-20', time: '10:00', note: '', createdAt: 1, updatedAt: 1 }
const { note: _, ...bare } = old
const stored = async (id: string) => (await db.transactions.get(id))!

describe('a transaction needs a note (FR-1.11)', () => {
  it('when it is an expense, an income or a refund: new or edited, and spaces are none', async () => {
    for (const kind of [{}, income, refund]) {
      for (const note of ['', '   ']) await expect(saveTransaction({ ...draft, ...kind, note })).rejects.toThrow(NoteMissingError)
      const { id } = await saveTransaction({ ...draft, ...kind, note: '  Kopi ' })
      expect((await stored(id)).note).toBe('Kopi')
      await expect(saveTransaction({ ...draft, ...kind, amount: 1, note: ' ' }, id)).rejects.toThrow('Isi catatannya dulu.')
      expect(await stored(id)).toMatchObject({ amount: 25_000, note: 'Kopi' })
    }
    expect(await db.transactions.count()).toBe(3)
  })

  it('but not when it is a transfer, whose fee still gets its own', async () => {
    const { id } = await saveTransaction({ ...draft, ...transfer, note: '', adminFee: 2_500 })
    expect((await stored(id)).note).toBe('')
    expect((await db.transactions.where('linkedId').equals(id).first())?.note).toBe('Biaya admin transfer')
  })

  it('and not for a schedule, which gives its name', async () => {
    const template = { type: 'expense', amount: 1_000, categoryId: 'cat-housing', walletId: CASH_WALLET_ID, note: '' } as const
    await saveRecurring({ name: 'Kos', template, frequency: 'daily', interval: 1, startDate: todayKey(), mode: 'auto' })
    await processRecurring()
    expect((await db.transactions.toArray()).map((tx) => tx.note)).toEqual(['Kos'])
  })

  it('and says so last: another mistake, or an archived wallet, comes first', async () => {
    await expect(saveTransaction({ ...draft, categoryId: undefined, note: '' })).rejects.toThrow('Pilih kategori')
    await db.wallets.update('bca', { archived: true })
    await expect(saveTransaction({ ...draft, walletId: 'bca', note: '' })).rejects.toThrow('Dompet BCA sudah diarsipkan')
  })
})

describe('Duplikat (FR-1.7)', () => {
  it('copies a note as it is stored, whatever is in the field now', async () => {
    const { id } = await saveTransaction(draft)
    for (const field of ['', '   ', 'Lain']) expect((await stored((await duplicateTransaction(id, field))!.id)).note).toBe('Makan siang')
  })

  it('asks for one when none is stored, gives it to the copy and leaves the old one as it was', async () => {
    for (const row of [old, bare as Transaction, { ...old, note: '  ' }]) {
      await db.transactions.clear()
      await db.transactions.put(row)
      for (const field of ['', '  ']) await expect(duplicateTransaction('old', field)).rejects.toThrow(NoteMissingError)
      expect(await db.transactions.count()).toBe(1)
      const copy = await duplicateTransaction('old', ' Kopi ')
      expect(await stored(copy!.id)).toMatchObject({ amount: 40_000, categoryId: 'cat-food', date: todayKey(), note: 'Kopi' })
      expect(await stored('old')).toEqual(row)
    }
  })

  it('copies a transfer as before, also when something is typed in its field', async () => {
    const { id } = await saveTransaction({ ...draft, ...transfer, note: '' })
    for (const field of ['', 'Lain']) expect((await stored((await duplicateTransaction(id, field))!.id)).note).toBe('')
  })

  it('names the archived wallet before it asks for a note', async () => {
    await db.transactions.put({ ...old, walletId: 'bca' })
    await db.wallets.update('bca', { archived: true })
    const refused = await duplicateTransaction('old', '').catch((e: unknown) => e)
    expect(refused).toBeInstanceOf(ValidationError)
    expect(refused).not.toBeInstanceOf(NoteMissingError)
    expect((refused as Error).message).toContain('BCA')
  })
})

describe('old transactions without a note', () => {
  beforeEach(async () => {
    await db.transactions.bulkPut([old, { ...(bare as Transaction), id: 'bare' }])
  })

  it('are deleted and brought back as they were', async () => {
    for (const id of ['old', 'bare']) {
      const before = await stored(id)
      const removed = await deleteTransaction(id)
      expect(await db.transactions.get(id)).toBeUndefined()
      await restoreTransactions(removed)
      expect(await stored(id)).toEqual(before)
    }
  })

  it('are in a backup and a table, and come back by replacing and by merging', async () => {
    const made = await exportBackup()
    if (!made.ok) throw new Error('no backup')
    const file: typeof made.file = JSON.parse(JSON.stringify(made.file))
    expect(file.data.transactions.map((tx) => [tx.id, tx.note]).sort()).toEqual([['bare', ''], ['old', '']])
    const table = transactionsToCsv(await db.transactions.toArray(), () => 'Makan & Minum', () => 'Tunai')
    expect(table.split('\r\n').slice(1, 3)).toEqual(Array(2).fill('2026-08-20;10:00;Pengeluaran;Makan & Minum;Tunai;;40000;'))

    for (const mode of ['replace', 'merge'] satisfies RestoreMode[]) {
      await db.transactions.clear()
      const { preview } = planRestore(await readAllData(), file.data, mode, {}, todayKey())
      await applyRestore(file, preview)
      expect((await db.transactions.toArray()).map((tx) => [tx.id, tx.note]).sort(), mode).toEqual([['bare', ''], ['old', '']])
    }
  })

  it('only need one to save a change', async () => {
    const edit = { ...draft, amount: 41_000, date: old.date }
    await expect(saveTransaction({ ...edit, note: '' }, 'old')).rejects.toThrow(NoteMissingError)
    expect(await stored('old')).toEqual(old)
    await saveTransaction(edit, 'old')
    expect(await stored('old')).toMatchObject({ amount: 41_000, note: 'Makan siang', createdAt: 1 })
  })
})
