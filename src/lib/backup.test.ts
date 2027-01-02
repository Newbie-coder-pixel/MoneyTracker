import { describe, expect, it } from 'vitest'
import withPin from '../../e2e/fixtures/backup-2026-08-20-with-pin.json'
import { settingsFromRows } from '../db/settings'
import type { RecurringTemplate } from '../db/types'
import { MAX_AMOUNT } from './money'
import { backupAgeDays, backupFileName, BACKUP_TABLES, checkBackup, isOutdated, passwordAccount, type AppData, type BackupTable } from './backup'

const wallet = { id: 'w1', name: 'Tunai', type: 'cash', initialBalance: 0, initialDate: '2026-01-01', archived: false }
const category = { id: 'c1', name: 'Makan', kind: 'expense' }
const tx = { id: 't1', type: 'expense', amount: 25_000, categoryId: 'c1', walletId: 'w1', date: '2026-10-15', time: '11:13', note: '' }
const transfer = { ...tx, id: 't2', type: 'transfer', categoryId: undefined, toWalletId: 'w2' }
const budget = { id: 'b1', categoryId: 'c1', period: '2026-10', amount: 100_000, autoRepeat: true, alerted80: false, alerted100: false }
const schedule = {
  id: 'r1',
  name: 'Kos',
  template: { type: 'expense', amount: 1_500_000, categoryId: 'c1', walletId: 'w1', note: '' },
  frequency: 'monthly',
  interval: 1,
  dayOfMonth: 31,
  startDate: '2026-08-31',
  mode: 'auto',
  paused: false,
}
const occurrence = { id: 'o1', recurringId: 'r1', date: '2026-08-31', status: 'done', transactionId: 't1' }

const empty = { wallets: [wallet], categories: [category], transactions: [], budgets: [], recurring: [], recurringOccurrences: [], reminders: [], settings: [] }
const file = (data: Record<string, unknown>) => ({ app: 'money-tracker', schemaVersion: 1, exportedAt: '', data: { ...empty, ...data } })
const check = (data: Record<string, unknown>) => checkBackup(file(data), 1)
/** What is wrong according to the message, e.g. "tanggal"; null when the file is fine. */
const problem = (data: Record<string, unknown>) => {
  const result = check(data)
  return result.ok ? null : /\((.+)\)/.exec(result.error)?.[1]
}

describe('checkBackup', () => {
  it('validates app id, schema version and tables', () => {
    expect(check({ transactions: [tx, { ...tx, id: 't2' }] })).toMatchObject({ ok: true, file: { data: { transactions: { length: 2 } } } })
    expect(checkBackup({ ...file({}), app: 'other' }, 1).ok).toBe(false)
    expect(checkBackup({ ...file({}), schemaVersion: 2 }, 1)).toMatchObject({ ok: false, error: expect.stringContaining('lebih baru') })
    expect(check({ budgets: undefined }).ok).toBe(false)
    expect(checkBackup(null, 1).ok).toBe(false)
  })

  it('rejects a row the calculations would choke on, naming table, row and field', () => {
    expect(check({ transactions: [tx, { ...tx, id: 't2', amount: '25000' }] })).toMatchObject({
      ok: false,
      error: 'Backup rusak: transaksi baris 2 tidak valid (nominal). Data kamu tidak diubah.',
      broken: { table: 'transactions', index: 1, field: 'amount', row: { id: 't2' } },
    })
    expect(problem({ transactions: [{ ...tx, amount: 0 }] })).toBe('nominal')
    expect(problem({ transactions: [{ ...tx, amount: 1.5 }] })).toBe('nominal')
    expect(problem({ transactions: [{ ...tx, date: '15/10/2026' }] })).toBe('tanggal')
    expect(problem({ transactions: [{ ...tx, type: 'gift' }] })).toBe('jenis')
    expect(problem({ transactions: [1] })).toBe('isi')
    expect(check({ wallets: [{ ...wallet, initialBalance: null }] })).toMatchObject({ error: expect.stringContaining('dompet baris 1') })
    expect(problem({ budgets: [{ ...budget, period: '2026-10-01' }] })).toBe('periode')
    expect(problem({ recurring: [{ ...schedule, template: { amount: 1, walletId: '' } }] })).toBe('dompet')
    // An amount beside the template is no use to a schedule: it would record nothing but NaN.
    const { type, categoryId, walletId } = schedule.template
    expect(problem({ recurring: [{ ...schedule, amount: 1, template: { type, categoryId, walletId } }] })).toBe('nominal')
    expect(problem({ settings: [{ value: 1 }] })).toBe('key')
  })

  it('accepts signed adjustments and optional fields left out', () => {
    expect(problem({ transactions: [{ ...tx, type: 'adjustment', amount: -5_000, categoryId: undefined }] })).toBeNull()
    // The difference between two balances can be larger than the largest amount of a form.
    expect(problem({ transactions: [{ ...tx, type: 'adjustment', amount: 1_500_000_000_000, categoryId: undefined }] })).toBeNull()
    expect(problem({ transactions: [{ ...tx, amount: 1_500_000_000_000 }] })).toBe('nominal')
  })

  it('knows the calendar and the clock', () => {
    const dated = (date: string) => problem({ transactions: [{ ...tx, date }] })
    expect(dated('2026-02-28')).toBeNull()
    expect(dated('2026-02-29')).toBe('tanggal')
    expect(dated('2028-02-29')).toBeNull()
    expect(dated('2026-04-31')).toBe('tanggal')
    expect(dated('2026-13-01')).toBe('tanggal')
    expect(dated('2026-00-10')).toBe('tanggal')
    expect(dated('12026-10-10')).toBe('tanggal')
    // A year typed too short is a mistake, but it is a date and the app stored it.
    expect(dated('0202-10-15')).toBeNull()
    expect(problem({ transactions: [{ ...tx, time: '24:00' }] })).toBe('jam')
    expect(problem({ transactions: [{ ...tx, time: '23:59' }] })).toBeNull()
    expect(problem({ wallets: [{ ...wallet, initialDate: '2026-02-30' }] })).toBe('tanggal awal')
    expect(problem({ budgets: [{ ...budget, period: '2026-13' }] })).toBe('periode')
    expect(problem({ recurring: [{ ...schedule, startDate: '2026-06-31' }] })).toBe('tanggal mulai')
    expect(problem({ recurring: [{ ...schedule, endDate: '2026-06-31' }] })).toBe('tanggal selesai')
    expect(problem({ recurringOccurrences: [{ ...occurrence, date: '2026-06-31' }] })).toBe('tanggal')
  })

  it('accepts only the values the app knows', () => {
    expect(problem({ wallets: [{ ...wallet, type: 'gold' }] })).toBe('jenis')
    expect(problem({ categories: [{ ...category, kind: 'transfer' }] })).toBe('jenis')
    expect(problem({ recurring: [{ ...schedule, frequency: 'hourly' }] })).toBe('frekuensi')
    expect(problem({ recurring: [{ ...schedule, frequency: undefined }] })).toBe('frekuensi')
    expect(problem({ recurring: [{ ...schedule, interval: 0 }] })).toBe('jarak pengulangan')
    expect(problem({ recurring: [{ ...schedule, dayOfMonth: 32 }] })).toBe('hari jadwal')
    expect(problem({ recurring: [{ ...schedule, mode: 'maybe' }] })).toBe('cara mencatat')
    expect(problem({ recurring: [{ ...schedule, template: { ...schedule.template, type: 'refund' } }] })).toBe('jenis')
    expect(problem({ recurringOccurrences: [{ ...occurrence, status: 'later' }] })).toBe('status')
    expect(problem({ reminders: [{ id: 'm1', kind: 'party', status: 'active' }] })).toBe('jenis')
    expect(problem({ reminders: [{ id: 'm1', kind: 'daily', status: 'later' }] })).toBe('status')
  })

  it('accepts only settings that make sense', () => {
    const setting = (key: string, value: unknown) => problem({ settings: [{ key, value }] })
    for (const [key, good, bad] of [
      ['monthStartDay', 31, 32],
      ['paydayWeekend', 'before', 'monday'],
      ['periodOverrides', { '2026-12': '2026-11-27' }, { '2026-12': '2026-11-31' }],
      ['dailyReminderTime', '21:00', '25:00'],
      ['hideBalance', true, 'yes'],
      ['onboarded', true, 1],
      ['lastBackupAt', 1_700_000_000_000, 'yesterday'],
      ['lastWalletId', 'w1', 5],
      ['amountToKeep', 0, -1],
      ['amountToKeep', MAX_AMOUNT, MAX_AMOUNT + 1],
      ['amountToKeep', 200_000, 200_000.5],
      ['answeredSalaries', ['t1', 't2'], 't1'],
      ['answeredSalaries', [], [5]],
    ] as const) {
      expect(setting(key, good), key).toBeNull()
      expect(setting(key, bad), key).toBe('nilai')
    }
    // A setting this version doesn't know is no reason to refuse the file. It is left out.
    expect(setting('theme', 'dark')).toBeNull()
    expect(check({ settings: [{ key: 'theme', value: 'dark' }, { key: 'hideBalance', value: true }] })).toMatchObject({ ok: true, file: { data: { settings: [{ key: 'hideBalance', value: true }] } } })
    // These stay on the phone they were made on, so what an old backup says about them doesn't matter.
    expect(setting('pinHash', 5)).toBeNull()
    expect(setting('pushEnabled', 'yes')).toBeNull()
    // Neither does it when nothing is said, while a setting that counts has to have a value.
    for (const key of ['theme', 'pinHash']) expect(setting(key, undefined), key).toBeNull()
    expect(setting('hideBalance', undefined)).toBe('nilai')
  })

  it('refuses ids that are there twice', () => {
    expect(check({ transactions: [tx, { ...tx }] })).toMatchObject({ error: expect.stringContaining('transaksi baris 2 tidak valid (ganda)') })
    expect(problem({ wallets: [wallet, { ...wallet, name: 'Lain' }] })).toBe('ganda')
    expect(problem({ settings: [{ key: 'hideBalance', value: true }, { key: 'hideBalance', value: false }] })).toBe('ganda')
    // The database allows one budget per category and month, and one occurrence per schedule and date.
    expect(problem({ budgets: [budget, { ...budget, id: 'b2' }] })).toBe('ganda')
    expect(problem({ recurringOccurrences: [occurrence, { ...occurrence, id: 'o2' }] })).toBe('ganda')
  })

  it('refuses a wallet or category that is not in the file', () => {
    expect(problem({ transactions: [{ ...tx, walletId: 'gone' }] })).toBe('dompetnya tidak ada')
    expect(problem({ transactions: [transfer] })).toBe('dompet tujuannya tidak ada')
    expect(problem({ transactions: [{ ...transfer, toWalletId: undefined }] })).toBe('dompet tujuannya tidak ada')
    expect(problem({ wallets: [wallet, { ...wallet, id: 'w2' }], transactions: [transfer] })).toBeNull()
    expect(problem({ transactions: [{ ...tx, categoryId: 'gone' }] })).toBe('kategorinya tidak ada')
    expect(problem({ budgets: [{ ...budget, categoryId: 'gone' }] })).toBe('kategorinya tidak ada')
    expect(problem({ budgets: [{ ...budget, categoryId: '__total__' }] })).toBeNull()
    expect(problem({ recurring: [{ ...schedule, template: { ...schedule.template, walletId: 'gone' } }] })).toBe('dompetnya tidak ada')
    expect(problem({ recurring: [{ ...schedule, template: { ...schedule.template, categoryId: 'gone' } }] })).toBe('kategorinya tidak ada')
    expect(problem({ recurring: [{ ...schedule, template: { ...schedule.template, type: 'transfer', toWalletId: 'gone' } }] })).toBe('dompet tujuannya tidak ada')
  })

  it('accepts what the app itself can leave behind', () => {
    // A deleted schedule: its transactions and handled dates stay.
    expect(problem({ transactions: [{ ...tx, recurringId: 'deleted', occurrenceDate: '2026-10-15' }], recurringOccurrences: [{ ...occurrence, recurringId: 'deleted' }] })).toBeNull()
    // An opening date that hasn't come yet, from an older version.
    expect(problem({ wallets: [{ ...wallet, initialDate: '2999-01-01' }] })).toBeNull()
    // A schedule on an archived wallet.
    expect(problem({ wallets: [{ ...wallet, archived: true }], recurring: [schedule] })).toBeNull()
    // The last used wallet can be deleted, and so can a transaction an occurrence points at.
    expect(problem({ settings: [{ key: 'lastWalletId', value: 'deleted' }], recurring: [schedule], recurringOccurrences: [occurrence] })).toBeNull()
    // Two transactions for the same date of a schedule, from a merge by an older version.
    const generated = { ...tx, recurringId: 'r1', occurrenceDate: '2026-08-31' }
    expect(problem({ transactions: [generated, { ...generated, id: 't2' }] })).toBeNull()
    // Older versions could delete "Biaya Admin" while unused, and still filed later transfer fees there.
    expect(problem({ transactions: [{ ...tx, categoryId: 'cat-admin-fee', linkedId: 'gone' }] })).toBeNull()
  })
})

/** One row of every table with every field it can have, so that a field that is added has to be here too. */
type Full<T> = { [K in keyof T]-?: T[K] extends RecurringTemplate ? Required<RecurringTemplate> : Exclude<T[K], undefined> }
const FULL: { [T in Exclude<BackupTable, 'settings'>]: Full<AppData[T][number]> } = {
  wallets: { id: 'w1', name: 'Visa', type: 'credit', color: '#dc2626', icon: 'credit-card', initialBalance: -5_000, initialDate: '2026-01-01', includeInTotal: true, creditLimit: 9_000_000, statementDay: 25, dueDay: 15, payLater: true, archived: false, order: 1, createdAt: 1_787_194_802_524 },
  categories: { id: 'c1', name: 'Lainnya', kind: 'expense', icon: 'ellipsis', color: '#78716c', isDefault: true, systemKey: 'other-expense', archived: false, order: 1, createdAt: 1_787_194_802_524 },
  transactions: { id: 't1', type: 'expense', amount: 25_000, categoryId: 'c1', walletId: 'w1', toWalletId: 'w1', date: '2026-10-15', time: '11:13', note: 'Kopi', recurringId: 'r1', occurrenceDate: '2026-10-15', linkedId: 't0', createdAt: 1_787_194_802_524, updatedAt: 1_787_194_802_524 },
  budgets: { id: 'b1', categoryId: 'c1', period: '2026-10', amount: 100_000, autoRepeat: true, alerted80: false, alerted100: false },
  recurring: {
    id: 'r1',
    name: 'Kos',
    template: { type: 'expense', amount: 1_500_000, categoryId: 'c1', walletId: 'w1', toWalletId: 'w1', note: 'Kos' },
    frequency: 'monthly',
    interval: 1,
    dayOfWeek: 1,
    dayOfMonth: 31,
    monthOfYear: 12,
    startDate: '2026-08-31',
    endDate: '2030-08-31',
    maxCount: 12,
    mode: 'auto',
    paused: false,
    lastProcessedDate: '2026-10-15',
    createdAt: 1_787_194_802_524,
  },
  recurringOccurrences: { id: 'o1', recurringId: 'r1', date: '2026-08-31', status: 'done', transactionId: 't1', amountOverride: 5_000, createdAt: 1_787_194_802_524, updatedAt: 1_787_194_802_524 },
  reminders: { id: 'm1', kind: 'bill', refId: 'recurring:r1:2026-10-31', title: 'Kos jatuh tempo besok', body: 'Nominal Rp 1.500.000.', dueAt: 1_787_194_802_524, status: 'active', link: '/lainnya/rutin', createdAt: 1_787_194_802_524 },
}
const TABLES = BACKUP_TABLES.filter((table) => table !== 'settings')
const settings = [{ key: 'monthStartDay', value: 25 }, { key: 'periodOverrides', value: { '2026-12': '2026-11-27' } }, { key: 'lastBackupAt', value: 1_787_194_802_524 }]
const fullFile = () => file({ ...Object.fromEntries(TABLES.map((table) => [table, [structuredClone(FULL[table])]])), settings })

/** The same file with something else in one row; undefined takes the field away. */
function changed(table: BackupTable, path: string, value: unknown) {
  const json = structuredClone(fullFile()) as unknown as { data: Record<string, Record<string, unknown>[]> }
  const keys = path.split('.')
  const last = keys.pop()!
  const row = keys.reduce((part, key) => part[key] as Record<string, unknown>, json.data[table][0])
  if (value === undefined) delete row[last]
  else row[last] = value
  return json
}
const pathsOf = (table: Exclude<BackupTable, 'settings'>) =>
  Object.entries(FULL[table]).flatMap(([key, value]): [string, unknown][] => (typeof value === 'object' ? [[key, value], ...Object.entries(value).map(([inner, v]): [string, unknown] => [`${key}.${inner}`, v])] : [[key, value]]))
const kindOf = (value: unknown) => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value)

describe('a crafted file (FR-9.2)', () => {
  it('has no field that takes a value of another type', () => {
    for (const table of TABLES) {
      for (const [path, good] of pathsOf(table)) {
        for (const bad of [null, true, 1, 'x', [], {}, [good], { value: good }]) {
          if (kindOf(bad) !== kindOf(good)) expect(checkBackup(changed(table, path, bad), 1), `${table}.${path} = ${JSON.stringify(bad)}`).toMatchObject({ ok: false, broken: { table, index: 0 } })
        }
      }
    }
  })

  it('has no text that is too long for a phone to show, while everything a form takes still passes', () => {
    const long = (length: number) => 'aא'.repeat(length / 2)
    const TEXTS: Record<string, number> = { 'wallets.name': 200, 'categories.name': 200, 'recurring.name': 200, 'transactions.note': 2_000, 'recurring.template.note': 2_000, 'reminders.title': 2_000, 'reminders.body': 2_000 }
    for (const table of TABLES) {
      for (const [path, good] of pathsOf(table)) {
        const field = `${table}.${path}`
        if (typeof good === 'string') expect(checkBackup(changed(table, path, path === 'link' ? `/${long(100_000)}` : long(100_000)), 1), field).toMatchObject({ ok: false, broken: { table, index: 0 } })
        if (field in TEXTS) for (const [length, ok] of [[TEXTS[field], true], [TEXTS[field] + 2, false]] as const) expect(checkBackup(changed(table, path, long(length)), 1).ok, `${field} of ${length}`).toBe(ok)
      }
    }
    expect(problem({ settings: [{ key: 'lastWalletId', value: long(100_000) }] })).toBe('nilai')
  })

  it('cannot lock the phone, with a setting that changes what every object has', () => {
    const lock = JSON.parse('[{ "key": "__proto__", "value": { "pinHash": "x", "pinSalt": "y" } }]')
    // On a phone that has such a row already, it does nothing either.
    for (const rows of [lock, [...lock, { key: 'constructor', value: { pinHash: 'x' } }]]) expect(settingsFromRows(rows).pinHash).toBeUndefined()
    const result = check({ settings: lock })
    expect(result).toMatchObject({ ok: true, file: { data: { settings: [] } } })
  })

  it('cannot have a name or value that only the code behind it knows', () => {
    for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      expect(problem({ categories: [{ ...category, icon: name }] }), name).toBe('ikon')
      expect(problem({ wallets: [{ ...wallet, icon: name }] }), name).toBe('ikon')
      expect(problem({ wallets: [{ ...wallet, id: name }] }), name).toBe('id')
    }
    for (const color of ['url(https://example.com/x.png)', 'red', '#12345', '#1234567', '']) expect(problem({ categories: [{ ...category, color }] }), color).toBe('warna')
    for (const link of ['https://example.com', '//example.com', '/\\example.com', '/\t/example.com', '/ /example.com', 'javascript:alert(1)', 'lainnya', '']) expect(problem({ reminders: [{ ...FULL.reminders, link }] }), link).toBe('isi')
    for (const link of ['/', '/?add=expense', '/lainnya/dompet/w1']) expect(problem({ reminders: [{ ...FULL.reminders, link }] }), link).toBeNull()
    // No date has such a moment, and writing one as text fails.
    for (const moment of [8.64e15 + 1, -8.64e15 - 1, 1e300]) {
      expect(problem({ settings: [{ key: 'lastBackupAt', value: moment }] })).toBe('nilai')
      expect(problem({ transactions: [{ ...tx, createdAt: moment }] })).toBe('isi')
      expect(problem({ reminders: [{ ...FULL.reminders, dueAt: moment }] })).toBe('isi')
    }
  })

  it('loses every field that the app does not have', () => {
    const extra = (json: object) => JSON.parse(JSON.stringify(json).replaceAll('{', '{"__proto__":{"archived":true},"extra":{"a":1},').replaceAll('"extra":{"a":1},}', '"extra":1}'))
    const json = fullFile()
    const { data } = json
    const padded = { ...extra({}), ...json, data: { ...extra({}), ...Object.fromEntries(Object.entries(data).map(([table, rows]) => [table, (rows as object[]).map((row) => (table === 'settings' ? { extra: 1, ...row } : extra(row)))])) } }
    const result = checkBackup(padded, 1)
    expect(JSON.stringify(padded)).toContain('extra')
    expect(JSON.stringify(result.ok && result.file)).toBe(JSON.stringify(json))
  })
})

describe('a file that is fine (FR-9.2)', () => {
  it('comes out as the same text, so that a backup can be compared with the data on the phone', () => {
    for (const json of [fullFile(), withPin]) {
      const result = checkBackup(structuredClone(json), 1)
      expect(JSON.stringify(result.ok && result.file)).toBe(JSON.stringify(json))
    }
  })

  it('gets what is missing filled in, and may leave out what is optional', () => {
    const FILLED = {
      wallets: { color: '#78716c', icon: 'wallet', includeInTotal: true, archived: false, order: 0, createdAt: 0 },
      categories: { icon: 'ellipsis', color: '#78716c', isDefault: false, archived: false, order: 0, createdAt: 0 },
      transactions: { note: '', createdAt: 0, updatedAt: 0 },
      budgets: { autoRepeat: true, alerted80: false, alerted100: false },
      recurring: { name: '', interval: 1, mode: 'confirm', paused: false, createdAt: 0, 'template.note': '' },
      recurringOccurrences: { createdAt: 0, updatedAt: 0 },
      reminders: { kind: 'daily', refId: '', title: '', body: '', dueAt: 0, status: 'dismissed', createdAt: 0 },
    }
    const OPTIONAL = {
      wallets: ['creditLimit', 'statementDay', 'dueDay', 'payLater'],
      categories: ['systemKey'],
      transactions: ['categoryId', 'toWalletId', 'recurringId', 'occurrenceDate', 'linkedId'],
      budgets: [],
      recurring: ['template.categoryId', 'template.toWalletId', 'dayOfWeek', 'dayOfMonth', 'monthOfYear', 'endDate', 'maxCount', 'lastProcessedDate'],
      recurringOccurrences: ['transactionId', 'amountOverride'],
      reminders: ['link'],
    }
    for (const table of TABLES) {
      const [filled, optional]: [Record<string, unknown>, string[]] = [FILLED[table], OPTIONAL[table]]
      for (const [path] of pathsOf(table)) {
        const result = checkBackup(changed(table, path, undefined), 1)
        const label = `${table} without ${path}`
        if (!(path in filled) && !optional.includes(path)) expect(result, label).toMatchObject({ ok: false, broken: { table, index: 0 } })
        else expect(result.ok && result.file, label).toEqual(changed(table, path, filled[path]))
      }
    }
  })

  it('is not outdated by what the phone has besides, or lacks', () => {
    const result = checkBackup(fullFile(), 1)
    if (!result.ok) throw new Error(result.error)
    const { note: _, ...bare } = FULL.transactions
    const phone = { ...structuredClone(result.file.data), settings: [...result.file.data.settings, { key: 'theme', value: 'dark' }] } as unknown as AppData
    expect(isOutdated(result.file, phone)).toBe(false)
    const phoneWithout = { ...phone, transactions: [bare] } as unknown as AppData
    const backupOfIt = checkBackup(file({ ...phoneWithout }), 1)
    expect(isOutdated((backupOfIt as { file: typeof result.file }).file, phoneWithout)).toBe(false)
    expect(isOutdated(result.file, { ...phone, transactions: [] })).toBe(true)
  })
})

describe('backupAgeDays', () => {
  const DAY = 86_400_000
  const made = (...days: number[]) => days.map((day) => ({ createdAt: day * DAY }))

  it('counts from the last backup, or else from the first wallet', () => {
    expect(backupAgeDays(undefined, [], 0)).toBeNull()
    expect(backupAgeDays(0, [], 31 * DAY)).toBe(31)
    expect(backupAgeDays(9 * DAY, made(2, 5), 31 * DAY)).toBe(22)
    expect(backupAgeDays(undefined, made(5, 2, 7), 31 * DAY)).toBe(29)
  })

  it('does not wait for a moment that is still to come, from a file or from a phone whose date was wrong', () => {
    expect(backupAgeDays(40 * DAY, made(5), 31 * DAY)).toBe(26)
    expect(backupAgeDays(8.64e15, made(40, 5), 31 * DAY)).toBe(26)
    expect(backupAgeDays(undefined, made(40), 31 * DAY)).toBeNull()
  })

  it('can take any number of wallets', () => {
    expect(backupAgeDays(undefined, made(...Array.from({ length: 1_000 }, () => 3), 1).concat(Array.from({ length: 300_000 }, () => ({ createdAt: 2 * DAY }))), 31 * DAY)).toBe(30)
  })
})

describe('the name of a backup file and of the entry for its password (FR-9.1, FR-9.7)', () => {
  // Local time, like the "Dibuat" on the screen.
  const at = (time: string) => new Date(`2026-12-30T${time}`).toISOString()

  it('have the same moment in them, so two files of one day are told apart', () => {
    const names = [at('08:05:00'), at('21:50:59')].map((exportedAt) => backupFileName({ exportedAt }))
    expect(names).toEqual(['money-tracker-backup-2026-12-30 0805.json', 'money-tracker-backup-2026-12-30 2150.json'])
    expect(names.map(passwordAccount)).toEqual(['Backup 2026-12-30 0805', 'Backup 2026-12-30 2150'])
  })

  it('are different for two files of the same minute, or one password would take the place of the other', () => {
    const [first, second] = [at('21:50:10'), at('21:50:45')]
    const names = [backupFileName({ exportedAt: first }), backupFileName({ exportedAt: second }, Date.parse(first)), backupFileName({ exportedAt: second }, undefined, first)]
    expect(names).toEqual(['money-tracker-backup-2026-12-30 2150.json', 'money-tracker-backup-2026-12-30 215045.json', 'money-tracker-backup-2026-12-30 215045.json'])
    expect(names.map(passwordAccount)).toEqual(['Backup 2026-12-30 2150', 'Backup 2026-12-30 215045', 'Backup 2026-12-30 215045'])
    // Any other minute is told apart without the seconds.
    for (const earlier of [at('21:49:59'), at('21:51:00'), undefined]) expect(backupFileName({ exportedAt: second }, earlier)).toBe('money-tracker-backup-2026-12-30 2150.json')
  })

  it('only use characters that the Files app of an iPhone takes, for an emergency copy too', () => {
    for (const unchecked of [undefined, true] as const) expect(backupFileName({ exportedAt: at('21:50:00'), unchecked })).toMatch(/^[a-zA-Z0-9 -]+\.json$/)
  })

  it('still belong together when the phone or browser added a number to the name', () => {
    for (const copy of [' 2', ' (1)', '-1']) expect(passwordAccount(`money-tracker-backup-2026-12-30 2150${copy}.json`)).toBe('Backup 2026-12-30 2150')
    for (const other of ['backup.json', 'money-tracker-backup-2026-12-30.json']) expect(passwordAccount(other)).toBeUndefined()
  })
})
