import { describe, expect, it } from 'vitest'
import type { Budget, Recurring, RecurringOccurrence, SettingRow, Transaction, Wallet, WeekendRule } from '../db/types'
import type { AppData } from './backup'
import { mergeData, openingConflicts } from './merge'

const data = (over: Partial<AppData> = {}): AppData => ({ wallets: [], categories: [], transactions: [], budgets: [], recurring: [], recurringOccurrences: [], reminders: [], settings: [], ...over })
const wallet = (id: string, initialBalance = 0, initialDate = '2026-01-01') => ({ id, name: id, initialBalance, initialDate }) as Wallet
const tx = (id: string, over: Partial<Transaction> = {}) => ({ id, type: 'expense', amount: 1, walletId: 'w', date: '2026-10-01', ...over }) as Transaction
const occurrence = (id: string, status: RecurringOccurrence['status'], over: Partial<RecurringOccurrence> = {}): RecurringOccurrence => ({ id, recurringId: 'kos', date: '2026-10-01', status, createdAt: 1, updatedAt: 1, ...over })
const budget = (id: string, amount: number) => ({ id, categoryId: 'food', period: '2026-10', amount }) as Budget
const setting = (key: SettingRow['key'], value: SettingRow['value']): SettingRow => ({ key, value })

const ids = (rows: { id: string }[]) => rows.map((row) => row.id)
const mergedTransactions = (phone: Transaction[], backup: Transaction[]) => ids(mergeData(data({ transactions: phone }), data({ transactions: backup }), {}).transactions)

describe('openingConflicts', () => {
  it('finds a different balance or date, only in wallets both sides have', () => {
    const phone = [wallet('same', 5), wallet('balance', 5), wallet('date', 5), wallet('mine')]
    const backup = [wallet('same', 5), wallet('balance', 7), wallet('date', 5, '2026-02-01'), wallet('theirs')]
    expect(openingConflicts(phone, backup)).toEqual([
      { id: 'balance', name: 'balance', person: false, phone: { initialBalance: 5, initialDate: '2026-01-01' }, backup: { initialBalance: 7, initialDate: '2026-01-01' } },
      { id: 'date', name: 'date', person: false, phone: { initialBalance: 5, initialDate: '2026-01-01' }, backup: { initialBalance: 5, initialDate: '2026-02-01' } },
    ])
  })
})

describe('mergeData', () => {
  it('gives each wallet the opening balance that was chosen for it, and leaves the rest of it alone', () => {
    const phone = [{ ...wallet('a', 1), name: 'Punyaku' }, wallet('b', 1)]
    const { wallets } = mergeData(data({ wallets: phone }), data({ wallets: [wallet('a', 2, '2026-03-01'), wallet('b', 2), wallet('c', 3)] }), { a: 'backup', b: 'phone' })
    expect(wallets).toEqual([{ ...wallet('a', 2, '2026-03-01'), name: 'Punyaku' }, wallet('b', 1), wallet('c', 3)])
  })

  it('skips a scheduled transaction this phone recorded itself, but not one of another date', () => {
    const recorded = { recurringId: 'kos', occurrenceDate: '2026-10-01' }
    // Moved to another day here: it is still the one of 1 October.
    expect(mergedTransactions([tx('here', { ...recorded, date: '2026-10-03' })], [tx('there', recorded), tx('next', { ...recorded, occurrenceDate: '2026-11-01' })])).toEqual(['here', 'next'])
    expect(mergedTransactions([tx('by-hand')], [tx('also-by-hand')])).toEqual(['by-hand', 'also-by-hand'])
  })

  it('adds or skips an admin fee together with its transfer', () => {
    const transfer = tx('move', { type: 'transfer', toWalletId: 'x' })
    const fee = tx('fee', { linkedId: 'move' })
    expect(mergedTransactions([], [transfer, fee])).toEqual(['move', 'fee'])
    // Edited here since, so its fee has another id, or none is left.
    expect(mergedTransactions([transfer, tx('new-fee', { linkedId: 'move' })], [transfer, fee])).toEqual(['move', 'new-fee'])
    expect(mergedTransactions([transfer], [transfer, fee])).toEqual(['move'])
    // Its transfer is one that this phone recorded itself.
    const scheduled = { recurringId: 'save', occurrenceDate: '2026-10-01' }
    expect(mergedTransactions([tx('mine', scheduled)], [{ ...transfer, ...scheduled }, fee])).toEqual(['mine'])
  })

  it('leaves out what was skipped here, with its admin fee, but not what was recorded here and then deleted', () => {
    const scheduled = { recurringId: 'kos', occurrenceDate: '2026-10-01' }
    const backup = data({
      transactions: [tx('move', { ...scheduled, type: 'transfer', toWalletId: 'x' }), tx('fee', { linkedId: 'move' }), tx('next', { ...scheduled, occurrenceDate: '2026-11-01' })],
      recurringOccurrences: [occurrence('there', 'done', { transactionId: 'move' })],
    })
    const merged = (mine: RecurringOccurrence['status']) => mergeData(data({ recurringOccurrences: [occurrence('here', mine)] }), backup, {})
    expect(ids(merged('skipped').transactions)).toEqual(['next'])
    expect(merged('skipped').recurringOccurrences).toEqual([occurrence('here', 'skipped')])
    expect(ids(merged('done').transactions)).toEqual(['move', 'fee', 'next'])
  })

  it('closes a waiting occurrence the way the backup says, and never opens one again', () => {
    const merged = (mine: RecurringOccurrence, theirs: RecurringOccurrence) => mergeData(data({ recurringOccurrences: [mine] }), data({ recurringOccurrences: [theirs] }), {}).recurringOccurrences
    const done = occurrence('there', 'done', { transactionId: 't', amountOverride: 5, updatedAt: 9 })
    expect(merged(occurrence('here', 'pending'), done)).toEqual([{ ...done, id: 'here', createdAt: 1 }])
    expect(merged(occurrence('here', 'pending'), occurrence('there', 'skipped'))).toMatchObject([{ id: 'here', status: 'skipped' }])
    expect(merged(occurrence('here', 'skipped'), done)).toEqual([occurrence('here', 'skipped')])
    expect(merged(occurrence('here', 'done'), occurrence('there', 'pending'))).toEqual([occurrence('here', 'done')])
  })

  it('keeps the settings, budgets and reminders of this phone', () => {
    const phone = data({ budgets: [budget('mine', 5)], settings: [setting('monthStartDay', 25)], reminders: [] })
    const backup = data({
      budgets: [budget('theirs', 9)],
      settings: [setting('monthStartDay', 1), setting('hideBalance', true), setting('lastBackupAt', 1)],
      reminders: [{ id: 'r' } as never],
    })
    const merged = mergeData(phone, backup, {})
    expect(merged.budgets).toEqual([budget('mine', 5)])
    expect(merged.settings).toEqual([setting('monthStartDay', 25), setting('hideBalance', true)])
    expect(merged.reminders).toEqual([])
  })

  it('takes over moved period starts only when this phone has the payday they were set for', () => {
    const moved = setting('periodOverrides', { '2026-10': '2026-10-23' })
    const payday = (day: number, weekend: WeekendRule) => [setting('monthStartDay', day), setting('paydayWeekend', weekend)]
    const merged = (mine: SettingRow[], theirs: SettingRow[]) => mergeData(data({ settings: mine }), data({ settings: theirs }), {}).settings
    const theirs = [...payday(25, 'before'), moved]
    expect(merged(payday(25, 'before'), theirs)).toEqual(theirs)
    // A phone that was set up in a hurry, with calendar months.
    expect(merged(payday(1, 'none'), theirs)).toEqual(payday(1, 'none'))
    expect(merged(payday(25, 'after'), theirs)).toEqual(payday(25, 'after'))
    // Without a payday of its own, the phone gets that of the backup too.
    expect(merged([], theirs)).toEqual(theirs)
    // Calendar months are the default, so a backup may not say it has them.
    expect(merged(payday(1, 'none'), [moved])).toEqual([...payday(1, 'none'), moved])
    // Starts that were moved here stay as they are.
    const mine = [...payday(25, 'before'), setting('periodOverrides', { '2026-11': '2026-11-24' })]
    expect(merged(mine, theirs)).toEqual(mine)
  })

  it('leaves the answers to "Gaji sudah masuk?" in the backup, because the start that they moved may not come along', () => {
    const merged = (mine: SettingRow[], theirs: SettingRow[]) => mergeData(data({ settings: mine }), data({ settings: theirs }), {}).settings
    const answers = (id: string) => setting('answeredSalaries', [id])
    expect(merged([setting('monthStartDay', 25)], [setting('monthStartDay', 31), setting('periodOverrides', { '2026-12': '2026-12-24' }), answers('theirs')])).toEqual([setting('monthStartDay', 25)])
    expect(merged([answers('mine')], [answers('theirs')])).toEqual([answers('mine')])
  })

  it('changes nothing the second time, down to the rows themselves', () => {
    const phone = data({ wallets: [wallet('a', 1)], transactions: [tx('mine')], recurringOccurrences: [occurrence('here', 'pending')] })
    const backup = data({
      wallets: [wallet('a', 2), wallet('b')],
      transactions: [tx('theirs'), tx('move', { type: 'transfer' }), tx('fee', { linkedId: 'move' })],
      budgets: [budget('b', 1)],
      recurring: [{ id: 'kos' } as Recurring],
      recurringOccurrences: [occurrence('there', 'done')],
      settings: [setting('hideBalance', true)],
    })
    const once = mergeData(phone, backup, { a: 'backup' })
    const twice = mergeData(once, backup, {})
    expect(openingConflicts(once.wallets, backup.wallets)).toEqual([])
    for (const table of Object.keys(once) as (keyof AppData)[]) {
      expect(twice[table]).toHaveLength(once[table].length)
      once[table].forEach((row, i) => expect(twice[table][i]).toBe(row))
    }
  })
})
