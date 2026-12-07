import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { messagesFor, setLang } from '../i18n'
import { retranslateBudgetReminders } from './budgets'
import { db } from './schema'
import { CASH_WALLET_ID, ensureSeeded, syncSeedNames } from './seed'
import { saveTransaction } from './transactions'
import { TOTAL_BUDGET_ID } from './types'

beforeEach(async () => {
  setLang('id')
  await db.delete()
  await db.open()
  await ensureSeeded()
})

afterEach(() => setLang('id'))

describe('language switch on stored data', () => {
  it('renames untouched default categories and the Cash wallet, and back', async () => {
    setLang('en')
    await syncSeedNames()
    expect((await db.categories.get('cat-food'))?.name).toBe('Food & Drinks')
    expect((await db.categories.get('cat-other-expense'))?.name).toBe('Other')
    expect((await db.wallets.get(CASH_WALLET_ID))?.name).toBe('Cash')

    setLang('id')
    await syncSeedNames()
    expect((await db.categories.get('cat-food'))?.name).toBe('Makan & Minum')
    expect((await db.categories.get('cat-other-expense'))?.name).toBe('Lainnya')
  })

  it('keeps names the user changed', async () => {
    await db.categories.update('cat-food', { name: 'Jajan' })
    await db.wallets.update(CASH_WALLET_ID, { name: 'Dompet saku' })
    setLang('en')
    await syncSeedNames()
    expect((await db.categories.get('cat-food'))?.name).toBe('Jajan')
    expect((await db.wallets.get(CASH_WALLET_ID))?.name).toBe('Dompet saku')
    expect((await db.categories.get('cat-transport'))?.name).toBe('Transport')
  })

  it('writes the admin-fee note in the language in use when it is saved', async () => {
    const cash = (await db.wallets.get(CASH_WALLET_ID))!
    await db.wallets.add({ ...cash, id: 'wallet-bank', name: 'BCA', type: 'bank', initialBalance: 500_000 })
    setLang('en')
    await saveTransaction({ type: 'transfer', amount: 100_000, walletId: 'wallet-bank', toWalletId: CASH_WALLET_ID, date: cash.initialDate, time: '10:00', note: '', adminFee: 2_500 })
    const fee = (await db.transactions.toArray()).find((tx) => tx.type === 'expense')
    expect(fee?.categoryId).toBe('cat-admin-fee')
    expect(fee?.note).toBe('Transfer admin fee')
  })

  it('rewrites open budget reminders in the new language', async () => {
    await db.budgets.add({ id: 'b1', period: '2026-12', categoryId: TOTAL_BUDGET_ID, amount: 100_000, autoRepeat: true, alerted80: true, alerted100: true })
    await db.reminders.add({ id: 'r1', kind: 'budget', refId: 'b1:100', title: 'Budget bulanan terlampaui', body: '…', dueAt: 1, status: 'active', createdAt: 1 })
    setLang('en')
    await retranslateBudgetReminders()
    const reminder = await db.reminders.get('r1')
    const m = messagesFor('en').budget
    expect(reminder?.title).toBe(m.reminderExceeded('', true))
    expect(reminder?.body).toBe(m.reminderBody(100))
  })
})
