import { describe, expect, it } from 'vitest'
import type { DateKey, Recurring, RecurringOccurrence, Transaction, Wallet } from '../db/types'
import { computeBalances } from './balance'
import { addDays, dateFromKey } from './dates'
import { monthPeriodOf, type PeriodConfig } from './period'
import { catchUp } from './recurring'
import { safeToSpend, type SafeInput } from './safeToSpend'

// Paid on the 12th, so on 2 January ten days are left, and the 11th is the last of them.
const TODAY = '2027-01-02'
const PAYDAY: PeriodConfig = { day: 12, weekend: 'none' }

const wallet = (id: string, initialBalance: number, over: Partial<Wallet> = {}): Wallet => ({
  id, name: id, type: 'bank', color: '', icon: '', initialBalance, initialDate: '2026-12-01', includeInTotal: true, archived: false, order: 0, createdAt: 0, ...over,
})
const CASH = wallet('cash', 1_035_000, { type: 'cash' })
const BANK = wallet('bank', 2_000_000)
const SAVINGS = wallet('savings', 5_000_000, { includeInTotal: false })
const CARD = wallet('card', -400_000, { type: 'credit' })
/** Above 0 they owe the user. */
const person = (id: string, balance = 0, over: Partial<Wallet> = {}) => wallet(id, balance, { type: 'person', includeInTotal: false, ...over })

/** When something was entered. */
const at = (date: DateKey, hours = 12, minutes = 0) => dateFromKey(date).setHours(hours, minutes)

let ids = 0
/** Entered on its own day, or today when that is still to come. */
const tx = (type: Transaction['type'], amount: number, date: DateKey, over: Partial<Transaction> = {}): Transaction => ({
  id: `tx${++ids}`, type, amount, categoryId: 'food', walletId: 'cash', date, time: '10:00', note: '', createdAt: at(date > TODAY ? TODAY : date), updatedAt: 0, ...over,
})
/** Once a month, unless said otherwise. */
const schedule = (id: string, amount: number, dayOfMonth: number, over: Partial<Omit<Recurring, 'template'>> & { template?: Partial<Recurring['template']> } = {}): Recurring => ({
  id, name: id, frequency: 'monthly', interval: 1, dayOfMonth, startDate: '2026-12-02', mode: 'auto', paused: false, lastProcessedDate: TODAY, createdAt: 0, ...over, template: { type: 'expense', amount, categoryId: 'housing', walletId: 'bank', note: '', ...over.template },
})
const occurrence = (recurringId: string, date: DateKey, status: RecurringOccurrence['status'], createdAt = 0): RecurringOccurrence => ({ id: `${recurringId} ${date}`, recurringId, date, status, createdAt, updatedAt: createdAt })

const lunch = tx('expense', 35_000, TODAY)
const RENT = schedule('rent', 900_000, 5)

const sum = (amounts: { amount: number }[]) => amounts.reduce((total, { amount }) => total + amount, 0)
const owed = (result: ReturnType<typeof safeToSpend>) => result.people.reduce((total, p) => total + p.owed, 0)

/** The wallets above, lunch today, and what a test has besides those. What it says always adds up. */
function look(data: Partial<SafeInput> = {}, { today = TODAY, rule = PAYDAY, toKeep = 0 } = {}) {
  const { wallets = [CASH, BANK, SAVINGS, CARD], txs = [lunch], recurring = [], occurrences = [] } = data
  const result = safeToSpend({ wallets, txs, recurring, occurrences, balances: computeBalances(wallets, txs, today) }, monthPeriodOf(today, rule), today, toKeep)
  expect(result.balance - result.debt - owed(result) - sum(result.needed) - result.toKeep).toBe(result.safe)
  expect(result.share - result.spentToday).toBe(result.left)
  // Below 0 it is what is missing and what is used of the kept money, together.
  expect(result.missing + result.usedOfKept).toBe(Math.max(0, -result.safe))
  return result
}
/** Without anything to pay. */
const PLAIN = 2_600_000
/** The name and date of everything that is still needed. */
const needed = (data: Partial<SafeInput>, options?: Parameters<typeof look>[1]) => look(data, options).needed.map((n) => `${'tx' in n ? n.tx.type : n.schedule.id}${'waiting' in n && n.waiting ? ' waits' : ''} ${n.date} ${n.amount}`)

describe('safe until payday', () => {
  it('is what is in the wallets without the debt, the bills, the plans and what is kept (example of the user)', () => {
    const result = look({ txs: [lunch, tx('expense', 100_000, '2027-01-08')], recurring: [RENT] }, { toKeep: 200_000 })
    expect(result).toMatchObject({ until: '2027-01-11', daysLeft: 10, balance: 3_000_000, debt: 400_000, toKeep: 200_000, safe: 1_400_000, spentToday: 35_000, share: 143_500, left: 108_500, state: 'fine' })
    expect(result.needed).toMatchObject([{ date: '2027-01-05', amount: 900_000 }, { date: '2027-01-08', amount: 100_000 }])
    expect([result.wallets, result.cards].map((all) => all.map((w) => w.id))).toEqual([['cash', 'bank'], ['card']])
  })

  it('has the money of active wallets in the total, and the debt of every active card once', () => {
    expect(look()).toMatchObject({ balance: 3_000_000, debt: 400_000, safe: PLAIN })
    const visa = wallet('visa', -50_000, { type: 'credit', includeInTotal: false })
    const wallets = [CASH, BANK, SAVINGS, CARD, visa, wallet('paid too much', 70_000, { type: 'credit' }), wallet('old', 10_000, { archived: true }), wallet('old card', -10_000, { type: 'credit', archived: true })]
    // Whether a card has a debt makes no difference for being named.
    expect(look({ wallets })).toMatchObject({ balance: 3_000_000, debt: 450_000, safe: PLAIN - 50_000, cards: [{ id: 'card' }, { id: 'visa' }, { id: 'paid too much' }] })
    // Paying the card moves money and debt alike.
    expect(look({ txs: [lunch, tx('transfer', 300_000, TODAY, { walletId: 'bank', toWalletId: 'card' })] })).toMatchObject({ balance: 2_700_000, debt: 100_000, safe: PLAIN })
  })

  it('leaves room for the expenses of schedules from today to the last day, but not for those already recorded or skipped', () => {
    const daily = (id: string, startDate: DateKey, endDate?: DateKey) => schedule(id, 1_000, 1, { frequency: 'daily', startDate, endDate })
    const recurring = [schedule('first', 1_000, 2), schedule('last', 1_000, 11), schedule('after', 1_000, 12), schedule('before', 1_000, 1), daily('each', '2027-01-09', '2027-01-20'), schedule('paused', 1_000, 5, { paused: true })]
    expect(needed({ recurring })).toEqual(['first 2027-01-02 1000', 'each 2027-01-09 1000', 'each 2027-01-10 1000', 'last 2027-01-11 1000', 'each 2027-01-11 1000'])
    const occurrences = [occurrence('first', TODAY, 'done'), occurrence('last', '2027-01-11', 'skipped'), occurrence('each', '2027-01-10', 'skipped')]
    expect(needed({ recurring, occurrences })).toEqual(['each 2027-01-09 1000', 'each 2027-01-11 1000'])
  })

  it('leaves room for what waits for confirmation, however old it is, and only once', () => {
    const recurring = [schedule('rent', 1_000, 1, { mode: 'confirm' }), schedule('gym', 2_000, 5, { paused: true })]
    const occurrences = [occurrence('rent', '2026-11-01', 'pending'), occurrence('rent', '2026-12-01', 'skipped'), occurrence('rent', '2027-01-01', 'pending'), occurrence('gym', '2026-12-05', 'pending'), occurrence('gone', '2026-12-05', 'pending')]
    expect(needed({ recurring, occurrences })).toEqual(['rent waits 2026-11-01 1000', 'gym waits 2026-12-05 2000', 'rent waits 2027-01-01 1000'])
    // The date of the phone was once ahead: what waits for a day in this period is there once, and a later one not yet.
    const ahead = [occurrence('rent', '2027-01-05', 'pending'), occurrence('rent', '2027-02-05', 'pending')]
    expect(needed({ recurring: [schedule('rent', 1_000, 5, { mode: 'confirm' })], occurrences: ahead })).toEqual(['rent waits 2027-01-05 1000'])
  })

  it('leaves room for planned expenses up to the last day, and never counts on money that is still to come', () => {
    const planned = [tx('expense', 1_000, '2027-01-11'), tx('expense', 2_000, '2027-01-12'), tx('income', 4_000_000, '2027-01-03', { categoryId: 'cat-salary' }), tx('refund', 90_000, '2027-01-03'), tx('transfer', 500_000, '2027-01-03', { walletId: 'savings', toWalletId: 'bank' })]
    const recurring = [schedule('salary', 4_000_000, 4, { template: { type: 'income' } }), schedule('from savings', 500_000, 4, { template: { type: 'transfer', walletId: 'savings', toWalletId: 'bank' } })]
    expect(needed({ txs: [lunch, ...planned], recurring })).toEqual(['expense 2027-01-11 1000'])
  })

  it('leaves out what another wallet pays, but not what a card pays', () => {
    const pays = (walletId: string) => ({ txs: [lunch, tx('expense', 1_000, '2027-01-08', { walletId })], recurring: [schedule('rent', 2_000, 5, { template: { walletId } })] })
    expect(needed(pays('savings'))).toEqual([])
    expect(needed(pays('card'))).toEqual(['rent 2027-01-05 2000', 'expense 2027-01-08 1000'])
    // Once they are recorded, the debt is that much higher, and nothing else has changed.
    expect(look(pays('card')).safe).toBe(look({ txs: [lunch, tx('expense', 3_000, TODAY, { walletId: 'card' })] }).safe)
  })

  it('leaves room for a bill of a schedule whose wallet is archived: on that day another wallet has to pay it', () => {
    const wallets = [CASH, BANK, SAVINGS, CARD, wallet('old', 0, { archived: true })]
    for (const walletId of ['old', 'gone']) {
      const recurring = [schedule('rent', 900_000, 5, { template: { walletId } })]
      expect(look({ wallets, recurring }).safe, walletId).toBe(PLAIN - 900_000)
      // The day comes, it can't be recorded, and it waits.
      const { transactions, occurrences } = catchUp({ recurring, recurringOccurrences: [], wallets, transactions: [] }, '2027-01-05', () => 'id')
      expect([transactions, needed({ wallets, recurring, occurrences }, { today: '2027-01-05' })], walletId).toEqual([[], ['rent waits 2027-01-05 900000']])
    }
  })

  it('leaves room for transfers to a wallet that does not count, with their fee, and for no other transfer', () => {
    const transfer = (walletId: string, toWalletId: string) => {
      const planned = tx('transfer', 300_000, '2027-01-08', { walletId, toWalletId, categoryId: undefined })
      return {
        txs: [lunch, planned, tx('expense', 2_500, '2027-01-08', { walletId, categoryId: 'cat-admin-fee', linkedId: planned.id })],
        recurring: [schedule('move', 50_000, 5, { template: { type: 'transfer', walletId, toWalletId, categoryId: undefined } })],
      }
    }
    expect(needed(transfer('bank', 'savings'))).toEqual(['move 2027-01-05 50000', 'transfer 2027-01-08 300000', 'expense 2027-01-08 2500'])
    // The money stays where it counts, or pays a debt that is counted already. The fee is gone all the same.
    for (const to of ['cash', 'card']) expect(needed(transfer('bank', to)), to).toEqual(['expense 2027-01-08 2500'])
    expect(needed(transfer('savings', 'bank'))).toEqual([])
    // With a card it makes a debt.
    expect(needed(transfer('card', 'savings'))).toEqual(['move 2027-01-05 50000', 'transfer 2027-01-08 300000', 'expense 2027-01-08 2500'])
  })
})

describe('left today', () => {
  it('goes down by what is bought, while the share stays the same until tomorrow', () => {
    const before = look()
    expect(before).toMatchObject({ share: 263_500, left: 228_500 })
    const bought = [lunch, tx('expense', 20_000, TODAY), tx('expense', 8_500, TODAY, { walletId: 'card', categoryId: 'fun' })]
    expect(look({ txs: bought })).toMatchObject({ safe: before.safe - 28_500, share: before.share, left: before.left - 28_500, state: 'fine' })
    // At midnight what was not spent is shared out again.
    expect(look({ txs: bought }, { today: '2027-01-03' })).toMatchObject({ safe: before.safe - 28_500, daysLeft: 9, spentToday: 0, share: 285_722, left: 285_722 })
  })

  it('is rounded down, so that it is never more than there is', () => {
    expect(look({ wallets: [CASH] })).toMatchObject({ safe: 1_000_000, share: 103_500 })
    expect(look({ wallets: [CASH] }, { rule: { day: 9, weekend: 'none' } })).toMatchObject({ daysLeft: 7, share: 147_857, left: 112_857 })
  })

  it('only looks at wallets that count and at cards', () => {
    expect(look({ txs: [lunch, tx('expense', 500_000, TODAY, { walletId: 'savings' })] })).toMatchObject({ spentToday: 35_000, safe: PLAIN })
    expect(look({ txs: [lunch, tx('transfer', 500_000, TODAY, { toWalletId: 'savings' }), tx('adjustment', -100_000, TODAY)] })).toMatchObject({ spentToday: 35_000, safe: PLAIN - 600_000 })
  })

  it('does not count a bill that its schedule recorded today: the money for it was set aside', () => {
    const recurring = [schedule('rent', 900_000, 2, { lastProcessedDate: '2027-01-01' })]
    const before = look({ recurring })
    const { transactions, occurrences } = catchUp({ recurring, recurringOccurrences: [], wallets: [BANK], transactions: [] }, TODAY, () => 'id')
    expect(transactions).toMatchObject([{ amount: 900_000, date: TODAY }])
    const after = look({ recurring, txs: [lunch, ...transactions], occurrences })
    expect(after.needed).toEqual([])
    expect(after).toMatchObject({ safe: before.safe, spentToday: 35_000, share: before.share, left: before.left })
  })

  it('does not count a planned expense on its day either, which is one that was entered on an earlier day', () => {
    const planned = (createdAt: number) => [lunch, tx('expense', 500_000, TODAY, { createdAt })]
    for (const [when, createdAt] of Object.entries({ 'last month': at('2026-12-20'), 'just before midnight': at('2027-01-01', 23, 59) })) {
      expect(look({ txs: planned(createdAt) }), when).toMatchObject({ safe: PLAIN - 500_000, spentToday: 35_000, left: 178_500 })
      // The day before it was needed, so the total is what it was.
      expect(look({ txs: planned(createdAt) }, { today: '2027-01-01' }), when).toMatchObject({ safe: PLAIN - 500_000, needed: { length: 2 } })
    }
    expect(look({ txs: planned(at(TODAY, 0, 0)) })).toMatchObject({ spentToday: 535_000, state: 'over' })
  })

  it('takes the day of a transfer for its fee, which is made anew when the transfer is edited', () => {
    const fee = (createdAt: number) => {
      const transfer = tx('transfer', 300_000, TODAY, { toWalletId: 'savings', createdAt })
      return [transfer, tx('expense', 2_500, TODAY, { categoryId: 'cat-admin-fee', linkedId: transfer.id, createdAt: at(TODAY) })]
    }
    expect(look({ txs: fee(at('2027-01-01')) }).spentToday).toBe(0)
    expect(look({ txs: fee(at(TODAY)) }).spentToday).toBe(2_500)
  })

  it('is as it was before something that is bought and brought back on the same day', () => {
    const { share, left } = look()
    expect(look({ txs: [lunch, tx('expense', 100_000, TODAY, { categoryId: 'clothes' }), tx('refund', 100_000, TODAY, { categoryId: 'clothes' })] })).toMatchObject({ share, left })
    expect(look({ txs: [lunch, tx('expense', 100_000, TODAY, { walletId: 'card' }), tx('refund', 60_000, TODAY, { walletId: 'card' })] })).toMatchObject({ spentToday: 75_000 })
  })

  it('shares a refund for something from last week over the days that are left', () => {
    // 1,400,000 would be safe without it.
    const wallets = [wallet('cash', 1_400_000)]
    const refund = tx('refund', 500_000, TODAY, { categoryId: 'clothes' })
    expect(look({ wallets, txs: [refund] })).toMatchObject({ safe: 1_900_000, spentToday: 0, share: 190_000, left: 190_000 })
    // Another wallet got it back: that changes nothing here.
    expect(look({ txs: [lunch, { ...refund, categoryId: 'food', walletId: 'savings' }] })).toMatchObject({ safe: PLAIN, spentToday: 35_000 })
  })
})

describe('left today, after "Sudah dibayar"', () => {
  /** A bill that is still to come was marked as paid: today, unless said otherwise. */
  const marked = (id: string, date: DateKey, createdAt = at(TODAY)) => occurrence(id, date, 'skipped', createdAt)
  const paid = (amount: number, date: DateKey = TODAY, over: Partial<Transaction> = {}) => tx('expense', amount, date, { categoryId: 'housing', ...over })
  const rent = [marked('rent', '2027-01-05')]
  const before = look({ recurring: [RENT] })

  it('is what it was before a bill was paid by hand: the money for it was set aside', () => {
    const txs = [lunch, paid(900_000)]
    expect(look({ recurring: [RENT], txs })).toMatchObject({ safe: before.safe - 900_000, spentToday: 935_000, paidToday: 0, state: 'over' })
    const after = look({ recurring: [RENT], txs, occurrences: rent })
    expect(after).toMatchObject({ safe: before.safe, needed: [], spentToday: 35_000, paidToday: 900_000, share: before.share, left: before.left })
    // The same with a card.
    expect(look({ recurring: [RENT], txs: [lunch, paid(900_000, TODAY, { walletId: 'card' })], occurrences: rent })).toMatchObject({ safe: before.safe, spentToday: 35_000, left: before.left })
  })

  it('leaves out what was paid, up to what was set aside', () => {
    expect(look({ recurring: [RENT], txs: [lunch, paid(870_000)], occurrences: rent })).toMatchObject({ spentToday: 35_000, paidToday: 870_000, safe: before.safe + 30_000 })
    expect(look({ recurring: [RENT], txs: [lunch, paid(950_000)], occurrences: rent })).toMatchObject({ spentToday: 85_000, paidToday: 900_000, safe: before.safe - 50_000 })
  })

  it('leaves out one expense only, the one closest to the bill, and nothing of another category', () => {
    const others = [paid(20_000), paid(300_000), tx('expense', 900_000, TODAY, { categoryId: 'fun' }), tx('refund', 5_000, TODAY, { categoryId: 'housing' })]
    expect(look({ recurring: [RENT], txs: [lunch, ...others, paid(880_000)], occurrences: rent })).toMatchObject({ paidToday: 880_000, spentToday: 35_000 + 20_000 + 300_000 - 5_000 + 900_000 })
    for (const [amount, closest] of [[290_000, 300_000], [150_000, 20_000], [165_000, 300_000]]) {
      expect(look({ recurring: [schedule('rent', amount, 5)], txs: others, occurrences: rent }).paidToday, `${amount}`).toBe(Math.min(amount, closest))
    }
  })

  it('leaves out one expense for each bill, also when they cost the same', () => {
    const recurring = [schedule('film', 50_000, 5), schedule('music', 50_000, 6), schedule('power', 200_000, 7)]
    const occurrences = [marked('film', '2027-01-05'), marked('music', '2027-01-06'), marked('power', '2027-01-07')]
    expect(look({ recurring, txs: [lunch, paid(50_000), paid(50_000), paid(187_350), paid(45_000)], occurrences })).toMatchObject({ paidToday: 287_350, spentToday: 80_000 })
    expect(look({ recurring, txs: [lunch, paid(50_000)], occurrences })).toMatchObject({ paidToday: 50_000, spentToday: 35_000 })
    // The film was paid long ago, and doesn't take away what paid the power.
    expect(look({ recurring, txs: [lunch, paid(200_000)], occurrences: [occurrences[0], occurrences[2]] })).toMatchObject({ paidToday: 200_000, spentToday: 35_000 })
  })

  it('hides nothing that was bought today when the bill was paid on an earlier day', () => {
    const bought = [lunch, paid(50_000), paid(300_000)]
    for (const day of ['2027-01-01', '2026-12-26']) {
      expect(look({ recurring: [RENT], txs: [...bought, paid(900_000, day)], occurrences: rent }), day).toMatchObject({ paidToday: 0, spentToday: 385_000 })
    }
    // Nor when something paid it that is not in what was spent today: another wallet, or an expense that was planned.
    for (const over of [{ walletId: 'savings' }, { createdAt: at('2026-12-28') }]) {
      expect(look({ recurring: [RENT], txs: [...bought, paid(900_000, TODAY, over)], occurrences: rent })).toMatchObject({ paidToday: 0, spentToday: 385_000 })
    }
  })

  it('knows the payment of today although the one of last month, or of a schedule, was closer', () => {
    const older = [paid(900_000, '2026-12-03'), paid(900_000, '2027-01-01', { recurringId: 'parking' })]
    expect(look({ recurring: [RENT], txs: [lunch, ...older, paid(950_000)], occurrences: rent })).toMatchObject({ paidToday: 900_000, spentToday: 85_000 })
    // Once a week, always 5,000 less than the schedule says: today's and the one of last week are as close.
    const cleaner = { recurring: [schedule('cleaner', 55_000, 5)], occurrences: [marked('cleaner', '2027-01-05')] }
    expect(look({ ...cleaner, txs: [paid(50_000, '2026-12-27'), paid(50_000)] })).toMatchObject({ paidToday: 50_000, spentToday: 0 })
  })

  it('leaves out what paid a bill of today as well, when its schedule has not recorded it', () => {
    // It got this day after the daily run, and a change only counts for the days after that.
    const recurring = [schedule('rent', 900_000, 2)]
    expect(needed({ recurring })).toEqual(['rent 2027-01-02 900000'])
    expect(look({ recurring, txs: [lunch, paid(900_000)], occurrences: [marked('rent', TODAY)] })).toMatchObject({ safe: before.safe, needed: [], paidToday: 900_000, spentToday: 35_000, left: before.left })
  })

  it('only changes on the day of the tap, and not by "Lewati" in Rutin', () => {
    const txs = [lunch, paid(900_000)]
    expect(look({ recurring: [RENT], txs, occurrences: [marked('rent', '2027-01-05', at('2027-01-01', 23, 59))] })).toMatchObject({ paidToday: 0, spentToday: 935_000 })
    // That changes one that was waiting, since today or longer. Even one of a day to come, when the date of the phone was once ahead.
    for (const date of ['2026-12-05', TODAY, '2027-01-05']) {
      const skipped = { ...occurrence('rent', date, 'skipped', at(TODAY, 0, 1)), updatedAt: at(TODAY) }
      expect(look({ recurring: [RENT], txs, occurrences: [skipped] }), date).toMatchObject({ paidToday: 0, spentToday: 935_000 })
    }
    // Nor by what the daily run recorded today, or has waiting: what was bought for as much is not the payment of that.
    for (const status of ['done', 'pending'] as const) {
      expect(look({ recurring: [schedule('rent', 900_000, 2)], txs, occurrences: [occurrence('rent', TODAY, status, at(TODAY, 0, 1))] }), status).toMatchObject({ paidToday: 0, spentToday: 935_000 })
    }
    const tomorrow = { recurring: [RENT], txs: [...txs, paid(60_000, '2027-01-03', { createdAt: at('2027-01-03') })], occurrences: rent }
    expect(look(tomorrow, { today: '2027-01-03' })).toMatchObject({ paidToday: 0, spentToday: 60_000 })
  })

  it('does not look for a payment of what is no expense, or what another wallet pays', () => {
    const txs = [lunch, paid(900_000)]
    for (const template of [{ type: 'transfer', toWalletId: 'savings' } as const, { walletId: 'savings' }, { type: 'income' } as const]) {
      expect(look({ recurring: [schedule('rent', 900_000, 5, { template })], txs, occurrences: rent })).toMatchObject({ paidToday: 0, spentToday: 935_000 })
    }
    expect(look({ txs, occurrences: rent }).paidToday).toBe(0)
    // The deposit that came back today is no payment, although it is exactly as much as the rent.
    expect(look({ recurring: [RENT], txs: [paid(880_000), tx('refund', 900_000, TODAY, { categoryId: 'housing' })], occurrences: rent })).toMatchObject({ paidToday: 880_000, spentToday: 0 })
  })
})

describe('with people (FR-11.6)', () => {
  const lookWith = (people: Wallet[], txs: Transaction[] = [], data: Partial<SafeInput> = {}, options?: Parameters<typeof look>[1]) => look({ wallets: [CASH, BANK, SAVINGS, CARD, ...people], ...data, txs: [lunch, ...txs] }, options)
  const debts = (result: ReturnType<typeof look>) => result.people.filter((p) => p.owed).map((p) => `${p.person.id} ${p.owed}`)
  const plans = (result: ReturnType<typeof look>) => result.needed.map((n) => [n.date, n.amount, n.of])
  const via = (id: string, amount: number, over: Partial<Transaction> = {}) => tx('expense', amount, TODAY, { walletId: id, ...over })
  const move = (amount: number, walletId: string, toWalletId: string, date: DateKey = TODAY) => tx('transfer', amount, date, { walletId, toWalletId, categoryId: undefined })

  it('never counts on what is owed to the user, and takes off what the user owes, for each person once', () => {
    const result = lookWith([person('riski', 300_000), person('dina', -50_000), person('adi', -20_000)])
    expect(result).toMatchObject({ safe: PLAIN - 70_000, people: [{ person: { id: 'riski' }, owed: 0 }, { person: { id: 'dina' }, owed: 50_000 }, { person: { id: 'adi' }, owed: 20_000 }] })
    // One can't pay for another, and who is archived or has "Bayar nanti" has no part in it.
    expect(debts(lookWith([person('riski', 300_000), person('dina', -50_000, { archived: true }), person('adi', -20_000, { payLater: true })]))).toEqual([])
    expect(lookWith([person('riski', 300_000, { includeInTotal: true })])).toMatchObject({ balance: 3_000_000, safe: PLAIN })
  })

  it('is lower by what is lent, and no higher by what somebody lends', () => {
    expect(lookWith([person('riski')], [move(100_000, 'bank', 'riski')])).toMatchObject({ safe: PLAIN - 100_000, spentToday: 35_000 })
    expect(lookWith([person('dina')], [move(100_000, 'dina', 'bank')])).toMatchObject({ balance: 3_100_000, safe: PLAIN, spentToday: 35_000 })
    // It is there to be spent when it only has to go back later.
    expect(lookWith([person('dina', 0, { payLater: true })], [move(100_000, 'dina', 'bank')])).toMatchObject({ safe: PLAIN + 100_000 })
    // Paying back changes nothing: it was taken off.
    expect(lookWith([person('dina', -80_000)], [move(80_000, 'bank', 'dina')]).safe).toBe(lookWith([person('dina', -80_000)]).safe)
  })

  describe('spent today through a person', () => {
    const safeToday = (people: Wallet[], txs: Transaction[]) => look({ wallets: [wallet('cash', 1_400_000), ...people], txs })

    it('is nothing when a debt is let off (example a of the user)', () => {
      expect(safeToday([person('riski', 200_000)], [])).toMatchObject({ safe: 1_400_000, left: 140_000 })
      expect(safeToday([person('riski', 200_000)], [via('riski', 200_000)])).toMatchObject({ safe: 1_400_000, spentToday: 0, share: 140_000, left: 140_000, state: 'fine' })
    })

    it('is only what the user owes them afterwards (example b)', () => {
      expect(safeToday([person('riski', 30_000)], [via('riski', 50_000)])).toMatchObject({ safe: 1_380_000, spentToday: 20_000, share: 140_000, left: 120_000 })
      expect(safeToday([person('riski', -30_000)], [via('riski', 50_000)])).toMatchObject({ safe: 1_320_000, spentToday: 50_000, share: 137_000 })
    })

    it('is nothing with "Bayar nanti" (example c)', () => {
      expect(safeToday([person('riski', 0, { payLater: true })], [via('riski', 50_000)])).toMatchObject({ safe: 1_400_000, spentToday: 0, left: 140_000 })
    })

    it('goes by the order of the day, and ends with the same in every order it was entered', () => {
      // 30.000 is owed to the user. Lunch uses that up, so coffee is all debt; what is lent in between covers the cinema.
      const day = [via('riski', 50_000, { time: '12:00' }), via('riski', 15_000, { time: '13:00' }), { ...move(100_000, 'cash', 'riski'), time: '14:00' }, via('riski', 40_000, { time: '19:00' })]
      for (const txs of [day, [...day].reverse(), [day[2], day[0], day[3], day[1]]]) {
        expect(safeToday([person('riski', 30_000)], txs)).toMatchObject({ safe: 1_300_000, spentToday: 35_000 })
      }
      // At the same time, the one that was entered first goes first. What counts is the same in all.
      const same = [via('riski', 50_000, { createdAt: at(TODAY, 12, 1) }), via('riski', 15_000, { createdAt: at(TODAY, 12, 2) })]
      for (const txs of [same, [...same].reverse()]) expect(safeToday([person('riski', 30_000)], txs)).toMatchObject({ spentToday: 35_000 })
    })

    it('says that somebody paid, whatever of it counts, because the amount is not the one in Riwayat', () => {
      for (const riski of [person('riski', 200_000), person('riski'), person('riski', 0, { payLater: true })]) expect(safeToday([riski], [via('riski', 50_000)]).byPeople).toBe(true)
      // Not when they only lent something, or for what was planned.
      expect(safeToday([person('riski')], [move(50_000, 'riski', 'cash'), via('riski', 50_000, { recurringId: 'netflix' }), lunch]).byPeople).toBe(false)
    })

    it('goes back with a refund of what they paid', () => {
      const back = tx('refund', 50_000, TODAY, { walletId: 'riski', time: '18:00' })
      expect(safeToday([person('riski', 30_000)], [via('riski', 50_000), back])).toMatchObject({ safe: 1_400_000, spentToday: 0, left: 140_000 })
    })

    it('leaves out what a schedule recorded, or what was planned, like for any wallet', () => {
      for (const over of [{ recurringId: 'netflix' }, { createdAt: at('2026-12-28') }]) {
        expect(safeToday([person('riski')], [via('riski', 50_000, over)])).toMatchObject({ safe: 1_350_000, spentToday: 0 })
      }
    })

    it('hides what paid a bill that was marked as paid, up to what it took', () => {
      const rent = { recurring: [RENT], occurrences: [occurrence('rent', '2027-01-05', 'skipped', at(TODAY))] }
      const housing = { categoryId: 'housing' }
      expect(lookWith([person('riski')], [via('riski', 900_000, housing)], rent)).toMatchObject({ safe: PLAIN - 900_000, spentToday: 35_000, paidToday: 900_000 })
      expect(lookWith([person('riski', 300_000)], [via('riski', 900_000, housing)], rent)).toMatchObject({ safe: PLAIN - 600_000, spentToday: 35_000, paidToday: 600_000 })
    })
  })

  describe('what is planned', () => {
    const DEBT = person('riski', -400_000)
    /** A repayment of 300.000 that was entered with a date, and one by schedule, on either side of each other. */
    const planned = (date: DateKey) => move(300_000, 'bank', 'riski', date)
    const repay = (day: number, over: Partial<Recurring> = {}) => schedule('repay', 300_000, day, { ...over, template: { type: 'transfer', walletId: 'bank', toWalletId: 'riski', categoryId: undefined } })

    it('is not taken off again when it pays the debt', () => {
      for (const result of [lookWith([DEBT], [planned('2027-01-08')]), lookWith([DEBT], [], { recurring: [repay(8)] }), lookWith([DEBT], [], { recurring: [repay(2, { mode: 'confirm' })], occurrences: [occurrence('repay', TODAY, 'pending')] })]) {
        expect(result).toMatchObject({ safe: PLAIN - 400_000, needed: [] })
      }
    })

    it('counts for what is above the debt, added up over all of them, in either order (example of the user)', () => {
      const [first, last] = ['2027-01-04', '2027-01-08']
      for (const result of [lookWith([DEBT], [planned(first), planned(last)]), lookWith([DEBT], [planned(last), planned(first)]), lookWith([DEBT], [planned(first)], { recurring: [repay(8)] }), lookWith([DEBT], [planned(last)], { recurring: [repay(4)] })]) {
        expect(result.safe).toBe(PLAIN - 600_000)
        // The first one is in the debt, and of the last one 100.000 is.
        expect([debts(result), plans(result)]).toEqual([['riski 400000'], [[last, 200_000, 300_000]]])
      }
    })

    it('comes to the same with an expense that the same person pays, whenever that is', () => {
      for (const date of ['2027-01-03', '2027-01-06', '2027-01-09']) {
        const dinner = tx('expense', 150_000, date, { walletId: 'riski' })
        // 600.000 is paid, and what Riski pays is less than the 200.000 that is too much.
        expect(lookWith([DEBT], [planned('2027-01-04'), dinner, planned('2027-01-08')]).safe, date).toBe(PLAIN - 600_000)
        const more = { ...dinner, amount: 250_000 }
        expect(lookWith([DEBT], [planned('2027-01-04'), more, planned('2027-01-08')]).safe, date).toBe(PLAIN - 650_000)
      }
    })

    it('counts in full with "Bayar nanti", because nothing of that was taken off (FR-11.6c)', () => {
      const later = person('riski', -400_000, { payLater: true })
      expect(lookWith([later])).toMatchObject({ safe: PLAIN })
      expect(lookWith([later], [planned('2027-01-08')], { recurring: [repay(4)] })).toMatchObject({ safe: PLAIN - 600_000, needed: [{ amount: 300_000, of: 300_000 }, { amount: 300_000, of: 300_000 }] })
    })

    it('counts what a person is going to pay, without what they owe the user', () => {
      const netflix = schedule('netflix', 60_000, 5, { template: { walletId: 'riski' } })
      expect(plans(lookWith([person('riski')], [], { recurring: [netflix] }))).toEqual([['2027-01-05', 60_000, 60_000]])
      expect(plans(lookWith([person('riski', 45_000)], [], { recurring: [netflix] }))).toEqual([['2027-01-05', 15_000, 60_000]])
      expect(plans(lookWith([person('riski', 60_000)], [], { recurring: [netflix] }))).toEqual([])
      expect(plans(lookWith([person('riski', 0, { payLater: true })], [], { recurring: [netflix] }))).toEqual([])
    })

    it('never counts on what comes in from a person, or from a wallet that is not in the total', () => {
      const comesIn = [move(500_000, 'riski', 'bank', '2027-01-04'), move(100_000, 'savings', 'riski', '2027-01-04'), tx('income', 90_000, '2027-01-04', { walletId: 'riski' })]
      for (const income of comesIn) expect(lookWith([DEBT], [income])).toMatchObject({ safe: PLAIN - 400_000, needed: [] })
      // Nor does it make room for what goes out to them after that.
      expect(plans(lookWith([person('dina')], [move(500_000, 'dina', 'bank', '2027-01-04'), move(500_000, 'bank', 'dina', '2027-01-09')]))).toEqual([['2027-01-09', 500_000, 500_000]])
    })

    it('counts one person paying another for what the user owes more in the end, never for what is less', () => {
      const [dina, riski] = [person('dina', -100_000), (balance: number) => person('riski', balance)]
      const pays = [move(150_000, 'riski', 'dina', '2027-01-04')]
      // Riski gets 150.000 more, and 100.000 of that pays Dina. The other 50.000 is then what she owes the user.
      expect(plans(lookWith([dina, riski(0)], pays))).toEqual([['2027-01-04', 50_000, 150_000]])
      // All or a part of it is what Riski owes the user: that is no money the user counts on.
      expect(lookWith([dina, riski(150_000)], pays)).toMatchObject({ safe: PLAIN - 100_000, needed: [] })
      expect(plans(lookWith([dina, riski(20_000)], pays))).toEqual([['2027-01-04', 30_000, 150_000]])
    })

    it('counts nothing when a person pays a card: that debt was taken off, and the new one takes its place', () => {
      const card = [move(200_000, 'riski', 'card', '2027-01-04')]
      expect(lookWith([person('riski')], card)).toMatchObject({ safe: PLAIN, needed: [] })
      // So paying that back costs nothing extra either.
      expect(lookWith([person('riski')], [...card, move(200_000, 'bank', 'riski', '2027-01-09')])).toMatchObject({ safe: PLAIN, needed: [] })
      // To a wallet that isn't in the total it is gone.
      expect(plans(lookWith([person('riski')], [move(200_000, 'riski', 'savings', '2027-01-04')]))).toEqual([['2027-01-04', 200_000, 200_000]])
    })

    it('leaves room for what waits for another wallet, because the one it was for is archived', () => {
      const gone = person('gone', 0, { archived: true })
      const to = (walletId: string, toWalletId: string) => [schedule('move', 50_000, 5, { template: { type: 'transfer', walletId, toWalletId, categoryId: undefined } })]
      expect(plans(lookWith([gone], [], { recurring: to('bank', 'gone') }))).toEqual([['2027-01-05', 50_000, 50_000]])
      expect(plans(lookWith([gone], [], { recurring: [schedule('netflix', 60_000, 5, { template: { walletId: 'gone' } })] }))).toEqual([['2027-01-05', 60_000, 60_000]])
      // It pays what is owed, whichever wallet it comes from.
      expect(lookWith([gone, DEBT], [], { recurring: to('gone', 'riski') })).toMatchObject({ safe: PLAIN - 400_000, needed: [] })
    })
  })
})

describe('what there is to say', () => {
  const withCash = (cash: number, toKeep = 0, txs: Transaction[] = []) => look({ wallets: [wallet('cash', cash)], txs, recurring: [schedule('rent', 900_000, 5, { template: { walletId: 'cash' } })] }, { toKeep })

  it('is by how much today\'s share is used up', () => {
    expect(withCash(1_000_000, 0, [tx('expense', 10_000, TODAY)])).toMatchObject({ share: 10_000, left: 0, state: 'fine' })
    expect(withCash(1_000_000, 0, [tx('expense', 20_000, TODAY)])).toMatchObject({ safe: 80_000, share: 10_000, left: -10_000, state: 'over' })
  })

  it('is how much is missing for the bills when even the money that is kept is not enough', () => {
    expect(withCash(899_999)).toMatchObject({ safe: -1, missing: 1, usedOfKept: 0, state: 'short' })
    expect(withCash(700_000, 100_000)).toMatchObject({ safe: -300_000, missing: 200_000, usedOfKept: 100_000, state: 'short' })
    // Spending today as well doesn't make it a matter of today's share.
    expect(withCash(900_000, 0, [tx('expense', 20_000, TODAY)])).toMatchObject({ missing: 20_000, share: 0, left: -20_000, state: 'short' })
  })

  it('is how much of the kept money is used when that is the only thing that is not enough', () => {
    expect(withCash(1_100_000, 200_000)).toMatchObject({ safe: 0, missing: 0, usedOfKept: 0, state: 'fine' })
    expect(withCash(1_000_000, 200_000)).toMatchObject({ safe: -100_000, missing: 0, usedOfKept: 100_000, state: 'keeping' })
    expect(withCash(900_000, 200_000)).toMatchObject({ safe: -200_000, missing: 0, usedOfKept: 200_000, state: 'keeping' })
  })

  it('does not jump when one rupiah more is needed than there is (example of the user)', () => {
    const bills = (amount: number) => look({ txs: [], wallets: [wallet('cash', 3_000_000)], recurring: [schedule('rent', amount, 5)] }, { toKeep: 200_000 })
    expect(bills(3_000_000)).toMatchObject({ missing: 0, usedOfKept: 200_000, state: 'keeping' })
    expect(bills(3_000_001)).toMatchObject({ safe: -200_001, missing: 1, usedOfKept: 200_000, state: 'short' })
  })
})

describe('the period', () => {
  const recurring = [RENT, schedule('phone', 50_000, 12), schedule('loan', 70_000, 9)]

  it('ends today: all that is safe is for today, and only today\'s bills are needed', () => {
    const last = { today: '2027-01-11' }
    expect(look({ recurring, occurrences: [occurrence('rent', '2027-01-05', 'done'), occurrence('loan', '2027-01-09', 'done')] }, last)).toMatchObject({ until: '2027-01-11', daysLeft: 1, needed: [], safe: PLAIN, share: PLAIN, left: PLAIN })
    const spent = tx('expense', 100_000, '2027-01-11', { createdAt: at('2027-01-11') })
    expect(look({ txs: [lunch, spent] }, last)).toMatchObject({ safe: PLAIN - 100_000, share: PLAIN, left: PLAIN - 100_000 })
    // The next one starts tomorrow.
    expect(look({ txs: [lunch, spent], recurring }, { today: '2027-01-12' })).toMatchObject({ until: '2027-02-11', daysLeft: 31, needed: [{ date: '2027-01-12' }, { date: '2027-02-05' }, { date: '2027-02-09' }] })
  })

  it('follows a payday that was moved, and one that falls on a weekend', () => {
    const until = (rule: PeriodConfig, today = TODAY) => {
      const { until, daysLeft, needed } = look({ recurring }, { rule, today })
      return [until, daysLeft, needed.map((n) => n.date)]
    }
    expect(until({ ...PAYDAY, overrides: { '2027-01': '2027-01-08' } })).toEqual(['2027-01-07', 6, ['2027-01-05']])
    expect(until({ ...PAYDAY, overrides: { '2027-01': '2027-01-15' } })).toEqual(['2027-01-14', 13, ['2027-01-05', '2027-01-09', '2027-01-12']])
    // It was moved to today, so the next period has begun.
    expect(until({ ...PAYDAY, day: 5, overrides: { '2027-01': TODAY } })).toEqual(['2027-02-04', 34, ['2027-01-05', '2027-01-09', '2027-01-12']])
    // The 10th is a Sunday.
    expect(until({ day: 10, weekend: 'before' })).toEqual(['2027-01-07', 6, ['2027-01-05']])
    expect(until({ day: 10, weekend: 'after' })).toEqual(['2027-01-10', 9, ['2027-01-05', '2027-01-09']])
  })
})

it('stays the same when the day comes of anything it left room for, whatever that is', () => {
  // The same "random" numbers on every run.
  let seed = 11
  const upTo = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  const pick = <T,>(all: T[]) => all[upTo(all.length)]
  // The card never has money on it, and nothing here brings any in: nobody counts on that.
  const wallets = [wallet('cash', 90_000_000), BANK, SAVINGS, wallet('card', -90_000_000, { type: 'credit' }), wallet('old', 0, { archived: true })]
  // People: one the user always owes, one whose debt is paid and made again all the time, one with "Bayar nanti", and one who is archived.
  wallets.push(person('deep', -90_000_000), person('near', -60_000), person('later', -60_000, { payLater: true }), person('gone', 0, { archived: true }))
  const flow = () => {
    const own = [['cash', 'bank'], ['cash', 'savings'], ['cash', 'card'], ['card', 'savings'], ['savings', 'savings']]
    const withPeople = [['cash', 'near'], ['bank', 'near'], ['card', 'near'], ['cash', 'deep'], ['cash', 'later'], ['cash', 'gone'], ['deep', 'near'], ['deep', 'later'], ['deep', 'card'], ['deep', 'savings'], ['near', 'savings']]
    const [walletId, toWalletId] = pick(upTo(2) ? own : withPeople)
    return upTo(3) ? { type: 'expense' as const, walletId: pick(['cash', 'bank', 'savings', 'card', 'near', 'near', 'deep', 'later']) } : { type: 'transfer' as const, walletId, toWalletId }
  }
  const yesterday = addDays(TODAY, -1)
  const seen = new Set<string>()
  for (let round = 0; round < 300; round++) {
    let txs = Array.from({ length: 12 }, () => tx('expense', 1 + upTo(50_000), addDays(yesterday, upTo(16)), { ...flow(), createdAt: at('2026-12-31') }))
    let recurring = Array.from({ length: 6 }, (_, i) =>
      schedule(`r${i}`, 1 + upTo(50_000), 1 + upTo(31), {
        ...(upTo(2) ? { frequency: 'daily', interval: 1 + upTo(3) } : {}), mode: pick(['auto', 'confirm']), paused: !upTo(5), lastProcessedDate: yesterday, template: upTo(6) ? flow() : { walletId: pick(['old', 'gone']) },
      }),
    )
    let occurrences = recurring.flatMap((r) => (upTo(3) ? [] : [occurrence(r.id, addDays(TODAY, upTo(5) - 2), pick(['skipped', 'pending']))]))
    const before = look({ wallets, txs, recurring, occurrences })
    for (let today = TODAY; today <= before.until; today = addDays(today, 1)) {
      const done = catchUp({ recurring, recurringOccurrences: occurrences, wallets, transactions: txs }, today, () => `new${++ids}`)
      txs = [...txs, ...done.transactions]
      occurrences = [...occurrences, ...done.occurrences]
      recurring = done.schedules
      const now = look({ wallets, txs, recurring, occurrences }, { today })
      // None of it was bought today either.
      expect([now.safe, now.spentToday], `round ${round}, ${today}`).toEqual([before.safe, 0])
      for (const n of now.needed) seen.add('tx' in n ? n.tx.type : `${n.schedule.template.type}${n.waiting ? ' waits' : ' to come'}`)
    }
  }
  expect([...seen].sort()).toEqual(['expense', 'expense to come', 'expense waits', 'transfer', 'transfer to come', 'transfer waits'])
})

describe('with 15,000 transactions and 500 schedules', () => {
  let looks = 0
  const counted = (row: Transaction) => ({
    ...row,
    get id() { return (looks++, row.id) },
    get date() { return (looks++, row.date) },
    get categoryId() { return (looks++, row.categoryId) },
    get amount() { return (looks++, row.amount) },
  })
  const recurring = Array.from({ length: 500 }, (_, i) => schedule(`r${i}`, 1_000 + i, 1, { frequency: 'daily', template: { categoryId: 'food' } }))
  const balances = new Map([['cash', 90_000_000], ['bank', 0]])
  const input = { wallets: [CASH, BANK], recurring, balances }

  it('looks at each transaction a few times, and not again for every schedule or for every other one of today', () => {
    const txs = Array.from({ length: 15_000 }, (_, i) =>
      counted(tx('expense', 1_000, i % 2 ? TODAY : addDays('2026-01-01', i % 380), { walletId: i % 3 ? 'cash' : 'bank', linkedId: i % 4 ? undefined : 'gone' })),
    )
    const occurrences = recurring.flatMap((r, i) => (i % 2 ? [occurrence(r.id, '2027-01-04', 'done')] : []))
    const planned = txs.filter((t) => t.date > TODAY && t.date <= '2027-01-11').length
    expect(planned).toBeGreaterThan(150)
    looks = 0
    const result = safeToSpend({ ...input, txs, occurrences }, monthPeriodOf(TODAY, PAYDAY), TODAY, 0)
    expect(looks).toBeLessThan(txs.length * 10)
    // Ten days of every schedule without the ones that are done, and the transactions of the nine days to come.
    expect(result.needed).toHaveLength(500 * 10 - 250 + planned)
    expect(result.safe).toBe(90_000_000 - sum(result.needed))
    expect(result.spentToday).toBe(7_500_000 + 1_000 * txs.filter((t, i) => !(i % 2) && t.date === TODAY).length)
  })

  it('does not go through all of them again for each bill that was marked as paid today', () => {
    // All of today, and all of them could be the payment of every bill.
    const txs = Array.from({ length: 15_000 }, (_, i) => counted(tx('expense', 1 + ((i * 7919) % 15_000), TODAY)))
    const occurrences = recurring.map((r) => occurrence(r.id, '2027-01-04', 'skipped', at(TODAY)))
    looks = 0
    const result = safeToSpend({ ...input, txs, occurrences }, monthPeriodOf(TODAY, PAYDAY), TODAY, 0)
    // Putting them in order takes about 14 comparisons each. Going through them for every bill would take 500.
    expect(looks).toBeLessThan(txs.length * 60)
    expect(result.paidToday).toBe(sum(recurring.map((r) => r.template)))
  })
})
