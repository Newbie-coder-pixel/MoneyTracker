import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { todayKey } from '../lib/dates'
import { earlySalary } from '../lib/earlySalary'
import { monthPeriodByKey, monthPeriodOf, periodConfig } from '../lib/period'
import { checkBudgets, setAutoRepeat, setBudget } from './budgets'
import { dismissSalary, savePayday, setPeriodStart, startPeriodEarly } from './payday'
import { db } from './schema'
import { ensureSeeded } from './seed'
import { getSettings } from './settings'
import { TOTAL_BUDGET_ID, type DateKey, type Transaction } from './types'

beforeEach(async () => {
  await db.delete()
  await db.open()
})

describe('payday actions', () => {
  it('saves the payday, marks the prompt done and clears old overrides', async () => {
    await db.settings.put({ key: 'periodOverrides', value: { '2026-12': '2026-12-20' } })
    await savePayday(31, 'before')
    const settings = await getSettings()
    expect(settings).toMatchObject({ monthStartDay: 31, paydayWeekend: 'before', paydayPromptDone: true })
    expect(settings.periodOverrides).toBeUndefined()
  })

  it('rejects a payday outside 1–31', async () => {
    await expect(savePayday(0, 'none')).rejects.toThrow()
    await expect(savePayday(32, 'none')).rejects.toThrow()
  })

  it('moves one period start within ±7 days and removes it again', async () => {
    await savePayday(25, 'none')
    await setPeriodStart('2026-12', '2026-12-22')
    let rule = periodConfig(await getSettings())
    expect(monthPeriodByKey('2026-12', rule).start).toBe('2026-12-22')
    expect(monthPeriodByKey('2026-11', rule).end).toBe('2026-12-21')

    await expect(setPeriodStart('2026-12', '2026-12-10')).rejects.toThrow('maksimal 7 hari')

    // Choosing the scheduled date (or none) removes the override.
    await setPeriodStart('2026-12', '2026-12-25')
    rule = periodConfig(await getSettings())
    expect(rule.overrides).toBeUndefined()
    expect(monthPeriodByKey('2026-12', rule).start).toBe('2026-12-25')
  })
})

describe('"Gaji sudah masuk?" (FR-4.5)', () => {
  const tx = (id: string, type: Transaction['type'], amount: number, date: DateKey, categoryId: string): Transaction => ({
    id, type, amount, categoryId, walletId: 'wallet-cash', date, time: '10:00', note: id, createdAt: 0, updatedAt: 0,
  })
  const question = async () => {
    const settings = await getSettings()
    return earlySalary(await db.transactions.toArray(), periodConfig(settings), todayKey(), settings.answeredSalaries)
  }
  const current = async () => monthPeriodOf(todayKey(), periodConfig(await getSettings()))
  /** Everything that moving a period can touch. */
  const everything = async () => ({ settings: await db.settings.toArray(), budgets: await db.budgets.toArray(), reminders: await db.reminders.toArray() })
  const budgets = async () => (await db.budgets.toArray()).map((b) => `${b.period} ${b.categoryId} ${b.amount}`).sort()

  beforeEach(async () => {
    // Paid on the last day of the month, but in December on the 24th. Since then 900,000 was spent.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-26T12:00:00') })
    await ensureSeeded()
    await savePayday(31, 'none')
    await db.transactions.bulkAdd([
      tx('salary', 'income', 8_000_000, '2026-12-24', 'cat-salary'),
      tx('groceries', 'expense', 1_000_000, '2026-12-10', 'cat-food'),
      tx('presents', 'expense', 900_000, '2026-12-25', 'cat-food'),
    ])
    await setBudget(await current(), TOTAL_BUDGET_ID, 2_000_000)
    await setBudget(await current(), 'cat-food', 1_000_000)
  })
  afterEach(() => void vi.useRealTimers())

  it('starts the period on the day of the salary, and does not ask again', async () => {
    const { period } = await startPeriodEarly((await question())!)
    expect(period).toEqual({ key: '2026-12', start: '2026-12-24', end: '2027-01-30' })
    expect(await current()).toEqual(period)
    expect(await question()).toBeNull()
    // Not even when the start is put back in Riwayat ("Ikuti jadwal").
    await setPeriodStart('2026-12', undefined)
    expect(await question()).toBeNull()
  })

  it('is undone without a trace: the start, the question, the copied budgets and what the bell said about them', async () => {
    const before = await everything()
    const { undo } = await startPeriodEarly((await question())!)
    // The new period has the same budgets, and the presents of the 25th are in it.
    expect(await budgets()).toEqual(['2026-11 __total__ 2000000', '2026-11 cat-food 1000000', '2026-12 __total__ 2000000', '2026-12 cat-food 1000000'])
    expect((await db.reminders.toArray()).length).toBeGreaterThan(before.reminders.length)
    await undo()
    expect(await everything()).toEqual(before)
    expect(await question()).toMatchObject({ date: '2026-12-24' })
  })

  it('leaves no old budget behind: the next period gets what is set after it was undone', async () => {
    const { undo } = await startPeriodEarly((await question())!)
    await undo()
    await setBudget(await current(), TOTAL_BUDGET_ID, 3_000_000)
    vi.setSystemTime(new Date('2026-12-31T08:00:00'))
    await checkBudgets([todayKey()])
    expect(await budgets()).toContain('2026-12 __total__ 3000000')
  })

  it('keeps the budgets that were there before, and a copy that was changed since, but not what the bell said about them', async () => {
    const bell = async () => (await db.reminders.toArray()).map((r) => r.refId).sort()
    const before = await bell()
    // Set ahead for January, so nothing gets copied.
    await setBudget(monthPeriodByKey('2026-12', periodConfig(await getSettings())), 'cat-food', 700_000)
    const ahead = await startPeriodEarly((await question())!)
    expect(await bell()).toHaveLength(before.length + 1)
    await ahead.undo()
    expect(await budgets()).toEqual(['2026-11 __total__ 2000000', '2026-11 cat-food 1000000', '2026-12 cat-food 700000'])
    expect(await bell()).toEqual(before)
    await db.budgets.where('period').equals('2026-12').delete()

    const { period, undo } = await startPeriodEarly((await question())!)
    await setBudget(period, 'cat-food', 1_200_000)
    await undo()
    expect(await budgets()).toEqual(['2026-11 __total__ 2000000', '2026-11 cat-food 1000000', '2026-12 cat-food 1200000'])
    expect(await bell()).toEqual(before)
    await db.budgets.where('period').equals('2026-12').delete()

    const again = await startPeriodEarly((await question())!)
    await setAutoRepeat('2026-12', false)
    await again.undo()
    expect((await budgets()).filter((budget) => budget.startsWith('2026-12'))).toHaveLength(2)
  })

  it('asks again after another payday was chosen, because that puts back every start that was moved', async () => {
    await startPeriodEarly((await question())!)
    await savePayday(30, 'none')
    expect(await current()).toMatchObject({ key: '2026-11', end: '2026-12-29' })
    expect(await question()).toMatchObject({ date: '2026-12-24', period: '2026-12' })
  })

  it('goes back to a start that was moved by hand before', async () => {
    await setPeriodStart('2026-12', '2026-12-28')
    await setPeriodStart('2026-10', '2026-10-29')
    const { undo } = await startPeriodEarly((await question())!)
    expect((await getSettings()).periodOverrides).toEqual({ '2026-12': '2026-12-24', '2026-10': '2026-10-29' })
    await undo()
    expect((await getSettings()).periodOverrides).toEqual({ '2026-12': '2026-12-28', '2026-10': '2026-10-29' })
  })

  it('goes back to a later start too, when the salary came on the payday itself after all', async () => {
    // Paid on the 25th. The start was moved to the 28th, because the salary seemed to be late.
    await savePayday(25, 'none')
    await setPeriodStart('2026-12', '2026-12-28')
    await db.transactions.update('salary', { date: '2026-12-25' })
    const before = await everything()
    const { undo } = await startPeriodEarly((await question())!)
    expect([(await current()).start, (await getSettings()).periodOverrides]).toEqual(['2026-12-25', undefined])
    await undo()
    expect(await everything()).toEqual(before)
    expect(await question()).toMatchObject({ date: '2026-12-25' })
  })

  it('undoes nothing when the start was moved again since', async () => {
    const { undo } = await startPeriodEarly((await question())!)
    await setPeriodStart('2026-12', '2026-12-25')
    const moved = await everything()
    await undo()
    expect(await everything()).toEqual(moved)
  })

  it('is all or nothing', async () => {
    const before = await everything()
    const failing = vi.spyOn(db.budgets, 'bulkAdd').mockRejectedValueOnce(new Error('disk full'))
    await expect(startPeriodEarly((await question())!)).rejects.toThrow('disk full')
    failing.mockRestore()
    expect(await everything()).toEqual(before)
  })

  it('can be dismissed for this salary, and asks about the next one', async () => {
    await dismissSalary((await question())!)
    expect([await question(), (await current()).key, await budgets()]).toEqual([null, '2026-11', ['2026-11 __total__ 2000000', '2026-11 cat-food 1000000']])
    await db.transactions.add(tx('bonus', 'income', 500_000, '2026-12-26', 'cat-salary'))
    expect(await question()).toMatchObject({ ids: ['bonus'] })
    // What is undone for that one has nothing to do with the first.
    const { undo } = await startPeriodEarly((await question())!)
    await undo()
    expect(await question()).toMatchObject({ ids: ['bonus'] })
    // Only the last answers are kept: nobody asks about older ones.
    for (let i = 0; i < 120; i++) await dismissSalary({ ids: [`s${i}`], date: '2026-12-26', period: '2026-12' })
    const { answeredSalaries } = await getSettings()
    expect([answeredSalaries?.length, answeredSalaries?.at(-1)]).toEqual([100, 's119'])
  })
})
