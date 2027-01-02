import 'fake-indexeddb/auto'
import { liveQuery } from 'dexie'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BackupFile } from '../lib/backup'
import { monthPeriodOf } from '../lib/period'
import { addDays, todayKey } from '../lib/dates'
import { isLoggedToday } from '../lib/loggedToday'
import { budgetsWithSpend, checkBudgets } from './budgets'
import { onManualTransactionSaved, onTransactionsChanged } from './events'
import { processRecurring, saveRecurring, setRecurringPaused, type RecurringDraft } from './recurring'
import { db } from './schema'
import { CASH_WALLET_ID, ensureSeeded } from './seed'
import { setSetting } from './settings'
import { deleteTransaction, restoreTransactions, saveTransaction } from './transactions'
import { ADMIN_FEE_CATEGORY_ID, TOTAL_BUDGET_ID, type Recurring } from './types'

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
  await ensureSeeded()
})

const expense = (amount: number, date = todayKey()) =>
  saveTransaction({ type: 'expense', amount, categoryId: 'cat-food', walletId: CASH_WALLET_ID, date, time: '12:00', note: 'Makan siang' })

describe('seed', () => {
  it('is idempotent', async () => {
    await ensureSeeded()
    await ensureSeeded()
    expect(await db.categories.count()).toBe(19)
    expect(await db.wallets.count()).toBe(1)
  })
})

describe('a text that no form takes, from a crafted file that an older version restored (FR-9.2)', () => {
  it('is read in part only, so that no screen has to show it, and a backup can be made', async () => {
    const { exportBackup } = await import('./backup')
    const long = 'aא'.repeat(100_000)
    const row = { id: 'x', createdAt: 1, updatedAt: 1 }
    await db.wallets.update(CASH_WALLET_ID, { name: long })
    await db.categories.update('cat-food', { name: long })
    const template = { type: 'expense' as const, amount: 1_000, categoryId: 'cat-food', walletId: CASH_WALLET_ID, note: long }
    await db.transactions.add({ ...row, ...template, date: todayKey(), time: '12:00' })
    await db.recurring.add({ ...row, name: long, template, frequency: 'daily', interval: 1, startDate: todayKey(), mode: 'auto', paused: true })
    await db.reminders.add({ ...row, kind: 'bill', refId: 'x', title: long, body: long, dueAt: 1, status: 'active' })

    const names = [(await db.wallets.get(CASH_WALLET_ID))!.name, (await db.categories.toArray()).find((c) => c.id === 'cat-food')!.name, (await db.recurring.toArray())[0].name]
    expect(names.map((name) => [name.length, name.slice(0, 2), name.at(-1)])).toEqual(Array(3).fill([200, 'aא', '…']))
    const [{ note }, { title, body }] = [(await db.transactions.where('walletId').equals(CASH_WALLET_ID).toArray())[0], (await db.reminders.bulkGet(['x']))[0]!]
    for (const text of [note, title, body, (await db.recurring.get('x'))!.template.note]) expect(text).toHaveLength(2_000)
    expect(await exportBackup()).toMatchObject({ ok: true })
    // Every other row is read as it is, and one that isn't there still isn't.
    expect(await db.categories.get('cat-fun')).toMatchObject({ name: 'Hiburan & Langganan', kind: 'expense' })
    expect(await db.wallets.get('gone')).toBeUndefined()
  })
})

describe('budget alerts end-to-end', () => {
  it('fires once at 80% and once at 100%', async () => {
    const period = monthPeriodOf(todayKey(), 1)
    await db.budgets.add({ id: 'b', categoryId: 'cat-food', period: period.key, amount: 1_000_000, autoRepeat: true, alerted80: false, alerted100: false })

    expect((await expense(500_000)).alerts).toEqual([])
    const at80 = await expense(300_000)
    expect(at80.alerts.map((a) => a.threshold)).toEqual([80])
    expect((await expense(10_000)).alerts).toEqual([])
    const at100 = await expense(190_000)
    expect(at100.alerts.map((a) => a.threshold)).toEqual([100])
    expect(await db.reminders.count()).toBe(2)
  })

  it('re-arms after a delete and restores on undo', async () => {
    const period = monthPeriodOf(todayKey(), 1)
    await db.budgets.add({ id: 'b', categoryId: TOTAL_BUDGET_ID, period: period.key, amount: 100_000, autoRepeat: true, alerted80: false, alerted100: false })
    const { id } = await expense(90_000)
    expect((await db.budgets.get('b'))?.alerted80).toBe(true)

    const removed = await deleteTransaction(id)
    expect((await db.budgets.get('b'))?.alerted80).toBe(false)

    await restoreTransactions(removed)
    expect((await db.budgets.get('b'))?.alerted80).toBe(true)
    expect((await budgetsWithSpend(period, todayKey()))[0].spent).toBe(90_000)
  })

  it('carries autoRepeat budgets into a new period', async () => {
    await db.budgets.add({ id: 'old', categoryId: 'cat-food', period: '2020-01', amount: 5, autoRepeat: true, alerted80: true, alerted100: false })
    await checkBudgets([todayKey()])
    const current = await db.budgets.where('period').equals(monthPeriodOf(todayKey(), 1).key).toArray()
    expect(current).toMatchObject([{ categoryId: 'cat-food', amount: 5, alerted80: false }])
  })
})

describe('transfer with admin fee (FR-1.5)', () => {
  it('stores the fee as a linked expense and removes it with the transfer', async () => {
    await db.wallets.add({ ...(await db.wallets.get(CASH_WALLET_ID))!, id: 'bca', name: 'BCA', type: 'bank' })
    const { id } = await saveTransaction({
      type: 'transfer',
      amount: 100_000,
      walletId: 'bca',
      toWalletId: CASH_WALLET_ID,
      date: todayKey(),
      time: '10:00',
      note: '',
      adminFee: 2_500,
    })
    const fee = await db.transactions.where('linkedId').equals(id).first()
    expect(fee).toMatchObject({ type: 'expense', amount: 2_500, categoryId: 'cat-admin-fee', walletId: 'bca' })

    await deleteTransaction(id)
    expect(await db.transactions.count()).toBe(0)
  })

  it('keeps the moment the transfer was entered, so that an edit is not something logged today (FR-8.1, FR-8.3)', async () => {
    const wallet = (await db.wallets.get(CASH_WALLET_ID))!
    await db.wallets.add({ ...wallet, id: 'bca', name: 'BCA', type: 'bank' })
    const transfer = { type: 'transfer', amount: 100_000, walletId: 'bca', toWalletId: CASH_WALLET_ID, date: '2026-12-27', time: '10:00', note: '' } as const
    const logged = vi.fn()
    const changed = vi.fn()
    const stop = [onManualTransactionSaved(logged), onTransactionsChanged(changed)]
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-27T10:00:00') })
    try {
      const [withFee, without] = [await saveTransaction({ ...transfer, adminFee: 2_500 }), await saveTransaction(transfer)]
      expect([logged, changed].map((told) => told.mock.calls.length)).toEqual([2, 2])

      vi.setSystemTime(new Date('2026-12-30T21:30:00'))
      await saveTransaction({ ...transfer, amount: 90_000, adminFee: 2_500 }, withFee.id)
      // One that gets its fee only now is an old transfer all the same.
      await saveTransaction({ ...transfer, adminFee: 6_500 }, without.id)
      const all = await db.transactions.toArray()
      expect(all.filter((tx) => tx.linkedId).map((tx) => tx.amount).sort()).toEqual([2_500, 6_500])
      expect(isLoggedToday(all, new Date())).toBe(false)
      // The server hears nothing of it, but the due dates it knows may have to change.
      expect([logged, changed].map((told) => told.mock.calls.length)).toEqual([2, 4])

      await saveTransaction({ ...transfer, date: '2026-12-30', adminFee: 2_500 })
      expect(isLoggedToday(await db.transactions.toArray(), new Date())).toBe(true)
      expect(logged).toHaveBeenCalledTimes(3)
    } finally {
      vi.useRealTimers()
      stop.forEach((end) => end())
    }
  })

  it('rejects the same source and destination', async () => {
    await expect(
      saveTransaction({ type: 'transfer', amount: 1, walletId: CASH_WALLET_ID, toWalletId: CASH_WALLET_ID, date: todayKey(), time: '10:00', note: '' }),
    ).rejects.toThrow('berbeda')
  })
})

describe('recurring catch-up (acceptance: app unopened for 3 months)', () => {
  const kos = (mode: Recurring['mode']): Recurring => ({
    id: 'kos',
    name: 'Kos',
    template: { type: 'expense', amount: 1_500_000, categoryId: 'cat-housing', walletId: CASH_WALLET_ID, note: '' },
    frequency: 'monthly',
    interval: 1,
    dayOfMonth: 1,
    startDate: '2026-07-01',
    mode,
    paused: false,
    lastProcessedDate: '2026-07-01',
    createdAt: 0,
  })

  it('creates 3 transactions without duplicates, even when run twice', async () => {
    await db.recurring.add(kos('auto'))
    await Promise.all([processRecurring('2026-10-05'), processRecurring('2026-10-05')])
    await processRecurring('2026-10-05')
    const txs = await db.transactions.where('recurringId').equals('kos').sortBy('date')
    expect(txs.map((t) => t.date)).toEqual(['2026-08-01', '2026-09-01', '2026-10-01'])
    expect(await db.recurringOccurrences.count()).toBe(3)
  })

  it('handles a schedule that is behind next to one that is up to date', async () => {
    await db.recurring.bulkAdd([kos('auto'), { ...kos('auto'), id: 'done', lastProcessedDate: '2026-10-05' }])
    expect(await processRecurring('2026-10-05')).toEqual({ created: 3, pending: 0 })
  })

  it('confirm mode creates pending occurrences only', async () => {
    await db.recurring.add(kos('confirm'))
    expect(await processRecurring('2026-10-05')).toEqual({ created: 0, pending: 3 })
    expect(await db.transactions.count()).toBe(0)
  })

  it('does not recreate a deleted generated transaction (FR-7.8)', async () => {
    await db.recurring.add({ ...kos('auto'), lastProcessedDate: '2026-09-30' })
    await processRecurring('2026-10-05')
    const [tx] = await db.transactions.toArray()
    await deleteTransaction(tx.id)
    await db.recurring.update('kos', { lastProcessedDate: '2026-09-30' }) // force a re-scan
    await processRecurring('2026-10-05')
    expect(await db.transactions.count()).toBe(0)
  })

  it('goes on from today after the date of the phone was ahead, and records no date a second time (FR-7.4, FR-7.6)', async () => {
    const day = (n: number) => addDays(todayKey(), n)
    await db.recurring.add({ ...kos('auto'), frequency: 'daily', dayOfMonth: undefined, startDate: day(-2), lastProcessedDate: day(30) })
    const occurrence = (n: number, status: 'done' | 'skipped' | 'pending') => ({ id: `${n}`, recurringId: 'kos', date: day(n), status, createdAt: 0, updatedAt: 0 })
    await db.recurringOccurrences.bulkAdd([occurrence(-2, 'done'), occurrence(1, 'skipped'), occurrence(2, 'pending'), occurrence(3, 'done')])
    const recorded = async () => (await db.transactions.toArray()).map((tx) => tx.date).sort()
    for (const n of [0, 5]) await processRecurring(day(n))
    expect(await recorded()).toEqual([])

    // What the switch in Rutin does when it goes off and on again, and the button below the note.
    await setRecurringPaused('kos', false)
    await processRecurring()
    // Yesterday has no occurrence either, but resuming starts today.
    expect(await recorded()).toEqual([day(0)])
    for (const n of [1, 2, 3, 4]) await processRecurring(day(n))
    expect(await recorded()).toEqual([day(0), day(4)])
    expect((await db.recurringOccurrences.toArray()).map((o) => `${o.date} ${o.status}`).sort()).toEqual(
      [`${day(-2)} done`, `${day(0)} done`, `${day(1)} skipped`, `${day(2)} pending`, `${day(3)} done`, `${day(4)} done`].sort(),
    )
  })

  describe('with a very long backlog', () => {
    // 1,372 dates.
    const kopi: Recurring = { ...kos('auto'), id: 'kopi', name: 'Kopi', frequency: 'daily', dayOfMonth: undefined, startDate: '2023-01-03', lastProcessedDate: undefined }

    it('records every date once, and lets the screens read in between', async () => {
      await db.recurring.bulkAdd([kos('confirm'), kopi])
      const seen: number[] = []
      const screen = liveQuery(() => db.transactions.count()).subscribe((n) => seen.push(n))
      expect(await processRecurring('2026-10-05')).toEqual({ created: 1372, pending: 3 })
      screen.unsubscribe()
      expect(seen.filter((n) => n > 0 && n < 1372).length).toBeGreaterThan(0)
      const dates = (await db.transactions.toArray()).map((tx) => tx.date).sort()
      expect([dates.length, new Set(dates).size, dates[0], dates.at(-1)]).toEqual([1372, 1372, '2023-01-03', '2026-10-05'])
      expect((await db.recurring.toArray()).map((r) => r.lastProcessedDate)).toEqual(['2026-10-05', '2026-10-05'])
    })

    it('goes on where it stopped when a step fails', async () => {
      await db.recurring.add(kopi)
      const add = db.transactions.bulkAdd.bind(db.transactions)
      const failing = vi.spyOn(db.transactions, 'bulkAdd').mockImplementationOnce(add as never).mockRejectedValueOnce(new Error('disk full'))
      await expect(processRecurring('2026-10-05')).rejects.toThrow('disk full')
      failing.mockRestore()
      const kept = await db.transactions.count()
      expect(kept).toBeGreaterThan(0)
      expect(await processRecurring('2026-10-05')).toEqual({ created: 1372 - kept, pending: 0 })
      expect(new Set((await db.transactions.toArray()).map((tx) => tx.date)).size).toBe(1372)
    })

    it('records nothing, and forgets nothing, when more was missed than can be real (FR-7.4)', async () => {
      const wrongYear = { ...kopi, id: 'salah', name: 'Salah', startDate: '1900-01-01' }
      await db.recurring.bulkAdd([kos('auto'), wrongYear])
      expect(await processRecurring('2026-10-05')).toEqual({ created: 0, pending: 0 })
      expect(await db.recurring.toArray()).toEqual([kos('auto'), wrongYear])
      // Once the wrong one is out of the way, the real one is still recorded.
      await setRecurringPaused('salah', true)
      expect(await processRecurring('2026-10-05')).toEqual({ created: 3, pending: 0 })
    })

    it('stops when a restore or a new schedule brings that in halfway', async () => {
      await db.recurring.add(kopi)
      const running = processRecurring('2026-10-05')
      while (!(await db.transactions.count())) await new Promise((resolve) => setTimeout(resolve))
      await db.recurring.add({ ...kopi, id: 'salah', name: 'Salah', startDate: '1900-01-01' })
      expect((await running).created).toBeLessThan(1372)
      expect(await db.transactions.where('recurringId').equals('salah').count()).toBe(0)
      expect((await db.recurring.get('salah'))?.lastProcessedDate).toBeUndefined()
    })
  })
})

describe('dates and intervals a form can save (FR-1.8, FR-3.2, FR-7.2)', () => {
  const schedule: RecurringDraft = {
    name: 'Kos',
    template: { type: 'expense', amount: 1, categoryId: 'cat-housing', walletId: CASH_WALLET_ID, note: '' },
    frequency: 'daily',
    interval: 1,
    startDate: '2026-12-01',
    mode: 'auto',
  }

  it('refuses a year that is a typo, for a new entry and an edit', async () => {
    await expect(expense(1, '0202-12-04')).rejects.toThrow('antara 2000 dan 2100')
    await expect(expense(1, '12026-12-04')).rejects.toThrow('antara 2000 dan 2100')
    expect(await db.transactions.count()).toBe(0)

    // One year typed as 0202 would record a daily schedule 100,000 times.
    await expect(saveRecurring({ ...schedule, startDate: '0202-12-04' })).rejects.toThrow('antara 2000 dan 2100')
    await expect(saveRecurring({ ...schedule, endDate: '20260-12-04' })).rejects.toThrow('antara 2000 dan 2100')
    const id = await saveRecurring({ ...schedule, endDate: '2027-01-01' })
    await expect(saveRecurring({ ...schedule, name: 'Lain', startDate: '0202-12-04' }, id)).rejects.toThrow('antara 2000 dan 2100')
    expect(await db.recurring.toArray()).toMatchObject([{ name: 'Kos', startDate: '2026-12-01' }])

    const { saveWallet } = await import('./wallets')
    const cash = (await db.wallets.get(CASH_WALLET_ID))!
    await expect(saveWallet({ ...cash, initialDate: '0202-12-04' }, CASH_WALLET_ID)).rejects.toThrow('antara 2000 dan 2100')
    expect(await db.wallets.get(CASH_WALLET_ID)).toEqual(cash)
  })

  it('refuses a schedule with a number that is not a whole one, or without the date it should end on', async () => {
    for (const number of [1.5, 0, -1, NaN]) {
      await expect(saveRecurring({ ...schedule, interval: number })).rejects.toThrow('angka bulat')
      await expect(saveRecurring({ ...schedule, maxCount: number })).rejects.toThrow('angka bulat')
    }
    await expect(saveRecurring({ ...schedule, endDate: '' })).rejects.toThrow('Isi tanggal berakhirnya')
    expect(await db.recurring.count()).toBe(0)
  })
})

describe('month start day', () => {
  it('uses the setting when grouping budgets', async () => {
    await setSetting('monthStartDay', 25)
    const period = monthPeriodOf(todayKey(), 25)
    await db.budgets.add({ id: 'b', categoryId: 'cat-food', period: period.key, amount: 10, autoRepeat: false, alerted80: false, alerted100: false })
    const { alerts } = await expense(10)
    expect(alerts).toHaveLength(1)
  })
})

describe('wallet rules (FR-3.8)', () => {
  const addWallet = async (id: string, initialBalance = 0) =>
    db.wallets.add({ ...(await db.wallets.get(CASH_WALLET_ID))!, id, name: id, initialBalance })

  it('keeps at least one active wallet', async () => {
    const { archiveBlocker, deleteWallet } = await import('./wallets')
    expect(await archiveBlocker(CASH_WALLET_ID)).toMatch('Minimal')
    await expect(deleteWallet(CASH_WALLET_ID)).rejects.toThrow('Minimal')
  })

  it('archives only at zero balance, deletes only without transactions', async () => {
    const { archiveBlocker, canDeleteWallet } = await import('./wallets')
    await addWallet('gopay', 50_000)
    expect(await archiveBlocker('gopay')).toMatch('Rp 0')
    expect(await canDeleteWallet('gopay')).toBe(true)
    await saveTransaction({ type: 'expense', amount: 50_000, categoryId: 'cat-food', walletId: 'gopay', date: todayKey(), time: '10:00', note: 'Makan siang' })
    expect(await archiveBlocker('gopay')).toBeNull()
    expect(await canDeleteWallet('gopay')).toBe(false)
  })

  it('refuses an opening date after today, for a new wallet and when editing one', async () => {
    const { saveWallet } = await import('./wallets')
    const draft = { name: 'Tabungan', type: 'bank' as const, color: '', icon: '', initialBalance: 700_000, includeInTotal: true }
    await expect(saveWallet({ ...draft, initialDate: '2026-12-04' }, undefined, '2026-12-03')).rejects.toThrow('setelah hari ini')
    expect(await db.wallets.count()).toBe(1)
    const id = await saveWallet({ ...draft, initialDate: '2026-12-03' }, undefined, '2026-12-03')

    // The day after, 4 December is fine; a later one still isn't, and changes nothing.
    await saveWallet({ ...draft, initialDate: '2026-12-04' }, id, '2026-12-04')
    await expect(saveWallet({ ...draft, name: 'Lain', initialDate: '2026-12-05' }, id, '2026-12-04')).rejects.toThrow('setelah hari ini')
    expect(await db.wallets.get(id)).toMatchObject({ name: 'Tabungan', initialDate: '2026-12-04' })
  })

  it('refuses a card with a debt below 0, which a pasted minus would make (FR-1.8)', async () => {
    const { saveWallet } = await import('./wallets')
    const card = { name: 'Visa', type: 'credit' as const, color: '', icon: '', initialDate: '2026-12-01', includeInTotal: true }
    await expect(saveWallet({ ...card, initialBalance: 500_000 })).rejects.toThrow('tanpa tanda minus')
    expect(await db.wallets.count()).toBe(1)
    await saveWallet({ ...card, initialBalance: 0 })
    await saveWallet({ ...card, initialBalance: -500_000 })
    await saveWallet({ ...card, type: 'bank', initialBalance: -500_000 })
    expect(await db.wallets.count()).toBe(4)
  })

  it('blocks archiving a credit card with debt', async () => {
    const { archiveBlocker } = await import('./wallets')
    await db.wallets.add({ ...(await db.wallets.get(CASH_WALLET_ID))!, id: 'cc', type: 'credit' })
    await saveTransaction({ type: 'expense', amount: 10, categoryId: 'cat-food', walletId: 'cc', date: todayKey(), time: '10:00', note: 'Makan siang' })
    expect(await archiveBlocker('cc')).toMatch('utang')
  })
})

describe('category rules (FR-2.5, FR-2.6)', () => {
  it('protects "Lainnya"', async () => {
    const { archiveCategory, canDeleteCategory } = await import('./categories')
    await expect(archiveCategory('cat-other-expense', true)).rejects.toThrow('Lainnya')
    expect(await canDeleteCategory('cat-other-expense')).toBe(false)
  })

  it('deletes only unused categories', async () => {
    const { canDeleteCategory } = await import('./categories')
    expect(await canDeleteCategory('cat-food')).toBe(true)
    await expense(1)
    expect(await canDeleteCategory('cat-food')).toBe(false)
  })

  it('never deletes "Biaya Admin", because transfer fees always go there, but can archive it', async () => {
    const { archiveCategory, canDeleteCategory, deleteCategory } = await import('./categories')
    expect(await canDeleteCategory(ADMIN_FEE_CATEGORY_ID)).toBe(false)
    await expect(deleteCategory(ADMIN_FEE_CATEGORY_ID)).rejects.toThrow('biaya transfer')
    await archiveCategory(ADMIN_FEE_CATEGORY_ID, true)
    expect(await db.categories.get(ADMIN_FEE_CATEGORY_ID)).toMatchObject({ archived: true })
  })

  it('creates a category typed after picking "Lainnya", or reuses one with the same name', async () => {
    const { findOrCreateCategory } = await import('./categories')
    const first = await findOrCreateCategory('  Kopi ', 'expense', { icon: 'coffee', color: '#ea580c' })
    expect(first.created).toBe(true)
    expect(await db.categories.get(first.id)).toMatchObject({ name: 'Kopi', kind: 'expense', archived: false, icon: 'coffee', color: '#ea580c' })
    // A reused category keeps its own look.
    expect(await findOrCreateCategory('kopi', 'expense', { icon: 'gift', color: '#2563eb' })).toEqual({ id: first.id, created: false })
    expect(await db.categories.get(first.id)).toMatchObject({ icon: 'coffee', color: '#ea580c' })
    expect((await findOrCreateCategory('Kopi', 'income')).created).toBe(true)
    await expect(findOrCreateCategory(' ', 'expense')).rejects.toThrow('wajib')
    await expect(findOrCreateCategory('lainnya', 'expense')).rejects.toThrow('Lainnya')
  })

  it('reorders within a kind', async () => {
    const { setCategoryOrder } = await import('./categories')
    const before = (await db.categories.where('kind').equals('expense').sortBy('order')).map((c) => c.id)
    expect(before.slice(0, 2)).toEqual(['cat-food', 'cat-transport'])
    // Unknown and other-kind ids are ignored; unlisted ones follow in their old order.
    await setCategoryOrder('expense', ['cat-transport', 'nope', 'cat-salary', 'cat-food'])
    const ordered = (await db.categories.where('kind').equals('expense').sortBy('order')).map((c) => c.id)
    expect(ordered.slice(0, 2)).toEqual(['cat-transport', 'cat-food'])
    expect(ordered.slice(2)).toEqual(before.slice(2))
  })
})

describe('backup & restore (acceptance: backup → delete all → restore)', () => {
  /** As on the screen: what the preview says is what gets saved. */
  const restoreBackup = async (file: BackupFile, mode: 'replace' | 'merge') => {
    const { readAllData } = await import('./backup')
    const { applyRestore, planRestore } = await import('./restore')
    await applyRestore(file, planRestore(await readAllData(), file.data, mode, {}, todayKey()).preview)
  }

  it('restores identical data and balances', async () => {
    const { exportBackup } = await import('./backup')
    const { deleteAllData } = await import('./restore')
    const { computeBalances } = await import('../lib/balance')
    await expense(25_000)
    await expense(10_000, '2026-01-15')
    await setSetting('monthStartDay', 25)
    await setSetting('pushClientId', 'device-a')
    await setSetting('biometricCredentialId', 'cred-a')
    const { file } = JSON.parse(JSON.stringify(await exportBackup()))
    expect(file.data.settings.some((r: { key: string }) => r.key === 'pushClientId')).toBe(false)
    expect(file.data.settings.some((r: { key: string }) => r.key === 'biometricCredentialId')).toBe(false)

    const before = computeBalances(await db.wallets.toArray(), await db.transactions.toArray(), todayKey())
    await deleteAllData({ snapshotsToo: false })
    expect(await db.transactions.count()).toBe(0)
    expect((await db.settings.get('pushClientId'))?.value).toBe('device-a') // this device stays registered
    expect(await db.settings.get('biometricCredentialId')).toBeUndefined() // the PIN is gone, so biometric unlock is too

    await restoreBackup(file, 'replace')
    expect(await db.transactions.count()).toBe(2)
    expect(computeBalances(await db.wallets.toArray(), await db.transactions.toArray(), todayKey())).toEqual(before)
    expect((await db.settings.get('monthStartDay'))?.value).toBe(25)
    expect((await db.settings.get('pushClientId'))?.value).toBe('device-a')
  })

  it.each(['replace', 'merge'] as const)('restores a wallet with an opening date in the future as it is (%s)', async (mode) => {
    const { exportBackup } = await import('./backup')
    const { checkBackup } = await import('../lib/backup')
    const { file } = JSON.parse(JSON.stringify(await exportBackup()))
    file.data.wallets.push({ ...file.data.wallets[0], id: 'tabungan', name: 'Tabungan', initialBalance: 700_000, initialDate: '2999-01-01' })
    expect(checkBackup(file, file.schemaVersion).ok).toBe(true)
    await restoreBackup(file, mode)
    expect(await db.wallets.get('tabungan')).toMatchObject({ initialBalance: 700_000, initialDate: '2999-01-01' })
  })

  it('merge skips existing ids and colliding budgets', async () => {
    const { exportBackup } = await import('./backup')
    await expense(1)
    await db.budgets.add({ id: 'b1', categoryId: 'cat-food', period: '2026-09', amount: 5, autoRepeat: true, alerted80: false, alerted100: false })
    const { file } = JSON.parse(JSON.stringify(await exportBackup()))
    file.data.budgets.push({ id: 'b2', categoryId: 'cat-food', period: '2026-09', amount: 9, autoRepeat: true, alerted80: false, alerted100: false })
    file.data.transactions.push({ ...file.data.transactions[0], id: 'new-one' })
    await restoreBackup(file, 'merge')
    expect(await db.transactions.count()).toBe(2)
    expect(await db.budgets.where('period').equals('2026-09').toArray()).toMatchObject([{ id: 'b1', amount: 5 }])
  })
})
