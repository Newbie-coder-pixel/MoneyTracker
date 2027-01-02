import { afterEach, describe, expect, it } from 'vitest'
import { readPdf } from '../../../e2e/readPdf.ts'
import type { Category, Transaction, Wallet } from '../../db/types'
import { setLang } from '../../i18n'
import type { PeriodConfig } from '../../lib/period'
import { makeExport, resolveChoice } from './exportFile'
import { exportPath, readExportPath, type ExportChoice } from './exportLink'

afterEach(() => setLang('id'))

const wallet = (id: string, initialDate: string): Wallet => ({ id, name: id.toUpperCase(), type: 'bank', color: '#000000', icon: 'wallet', initialBalance: 100_000, initialDate, includeInTotal: true, archived: false, order: 0, createdAt: 0 })
const tx = (id: string, date: string, extra: Partial<Transaction> = {}): Transaction => ({ id, type: 'expense', amount: 5_000, categoryId: 'food', walletId: 'cash', date, time: '08:00', note: id, createdAt: 0, updatedAt: 0, ...extra })
const wallets = [wallet('cash', '2026-10-05'), wallet('bca', '2026-11-01')]
const categories: Category[] = [{ id: 'food', name: 'Makan', kind: 'expense', icon: 'utensils', color: '#000000', isDefault: true, archived: false, order: 0, createdAt: 0 }]
const transactions = [
  tx('kopi', '2026-12-05'),
  tx('isi saldo', '2026-12-04', { type: 'transfer', categoryId: undefined, walletId: 'bca', toWalletId: 'cash' }),
  tx('biaya', '2026-12-04', { walletId: 'bca', linkedId: 'isi saldo', amount: 2_500 }),
  tx('rencana', '2027-01-10', { walletId: 'bca' }),
]
const payday30: PeriodConfig = { day: 30, weekend: 'none' }
const resolve = (choice: ExportChoice) => resolveChoice(choice, wallets, transactions, payday30, '2026-12-10')

describe('the period of an export (FR-9.3, FR-9.8)', () => {
  it('is the payday period of today, or the one before it', () => {
    expect(resolve({ period: 'current' })).toEqual({ selection: { start: '2026-11-30', end: '2026-12-29' }, period: 'Desember 2026 (30 Nov – 29 Des)' })
    expect(resolve({ period: 'previous', walletId: 'bca' })).toEqual({ selection: { start: '2026-10-30', end: '2026-11-29', walletId: 'bca' }, period: 'November 2026 (30 Okt – 29 Nov)' })
  })

  it('is everything there is, for one wallet everything of that wallet', () => {
    expect(resolve({ period: 'all' })).toEqual({ selection: { start: '2026-10-05', end: '2027-01-10' }, period: 'Semua waktu (5 Okt 2026 – 10 Jan 2027)' })
    expect(resolve({ period: 'all', walletId: 'cash' }).selection).toEqual({ start: '2026-10-05', end: '2026-12-10', walletId: 'cash' })
  })

  it('is what was picked, where no date is no limit', () => {
    expect(resolve({ period: 'custom', from: '2026-12-01', to: '2026-12-05' })).toEqual({ selection: { start: '2026-12-01', end: '2026-12-05' }, period: '1 Des 2026 – 5 Des 2026' })
    expect(resolve({ period: 'custom', from: '2026-12-01' }).selection).toEqual({ start: '2026-12-01', end: '2027-01-10' })
    expect(resolve({ period: 'custom', to: '2026-12-05' }).selection).toEqual({ start: '2026-10-05', end: '2026-12-05' })
    // Dates that were picked before don't count for another period.
    expect(resolve({ period: 'current', from: '2026-12-01', to: '2026-12-05' }).selection).toEqual({ start: '2026-11-30', end: '2026-12-29' })
  })
})

describe('the link from Riwayat and Statistik', () => {
  const opened = (path: string) => readExportPath(new URL(path, 'https://app.test').searchParams)

  it('keeps the dates and the wallet, and says which filters stay behind', () => {
    expect(opened(exportPath({ from: '2026-12-01', to: '2026-12-31', walletId: 'bca', narrowed: ['q', 'amount'] }))).toEqual({
      choice: { period: 'custom', from: '2026-12-01', to: '2026-12-31', walletId: 'bca' },
      narrowed: ['q', 'amount'],
    })
    expect(opened(exportPath({ from: '2026-12-01' }))).toEqual({ choice: { period: 'custom', from: '2026-12-01' }, narrowed: [] })
    expect(opened(exportPath({}))).toEqual({ choice: { period: 'all' }, narrowed: [] })
    expect(opened(exportPath({ walletId: 'bca' }))).toEqual({ choice: { period: 'all', walletId: 'bca' }, narrowed: [] })
  })

  it('is not there when the screen is opened from the menu', () => {
    expect(opened('/lainnya/backup')).toBeNull()
  })

  it('ignores what is not a date or a filter', () => {
    expect(opened('/lainnya/backup?from=kemarin&to=2026-12-31&filter=q,saldo')).toEqual({ choice: { period: 'custom', to: '2026-12-31' }, narrowed: ['q'] })
    expect(opened('/lainnya/backup?from=kemarin')).toEqual({ choice: { period: 'all' }, narrowed: [] })
  })
})

describe('makeExport', () => {
  const input = { wallets, categories, transactions, ...resolve({ period: 'current' }), today: '2026-12-10' }
  const madeAt = new Date(2026, 11, 31, 8, 15, 30)
  const forCash = { ...input, ...resolve({ period: 'all', walletId: 'cash' }) }

  it('names the file after what it is and when it was made, with characters that the Files app of an iPhone takes', async () => {
    const files = [await makeExport('csv', input, madeAt), await makeExport('pdf', input, madeAt)]
    expect(files.map((file) => [file.name, file.type])).toEqual([
      ['money-tracker-transaksi-2026-12-31 0815.csv', 'text/csv'],
      ['money-tracker-laporan-2026-12-31 0815.pdf', 'application/pdf'],
    ])
    setLang('en')
    expect((await makeExport('csv', input, madeAt)).name).toBe('money-tracker-transactions-2026-12-31 0815.csv')
    expect((await makeExport('pdf', input, madeAt)).name).toBe('money-tracker-report-2026-12-31 0815.pdf')
  })

  it('puts the transactions of the selection in a CSV, with the transfers from and to a wallet', async () => {
    const lines = async (selected: typeof input) => (await (await makeExport('csv', selected, madeAt)).text()).trimEnd().split('\r\n').slice(1)
    expect(await lines(input)).toEqual(['2026-12-04;08:00;Transfer;;BCA;CASH;5000;isi saldo', '2026-12-04;08:00;Pengeluaran;Makan;BCA;;2500;biaya', '2026-12-05;08:00;Pengeluaran;Makan;CASH;;5000;kopi'])
    expect(await lines(forCash)).toEqual(['2026-12-04;08:00;Transfer;;BCA;CASH;5000;isi saldo', '2026-12-05;08:00;Pengeluaran;Makan;CASH;;5000;kopi'])
    // A person is named where the wallet of the money would be (FR-11.7).
    const riski: Wallet = { ...wallet('riski', '2000-01-01'), name: 'Riski; kantor', type: 'person', initialBalance: 0 }
    const withRiski = { ...input, wallets: [...wallets, riski], transactions: [tx('pinjam', '2026-12-06', { type: 'transfer', categoryId: undefined, toWalletId: 'riski' }), tx('soto', '2026-12-07', { walletId: 'riski' })] }
    expect(await lines(withRiski)).toEqual(['2026-12-06;08:00;Transfer;;CASH;"Riski; kantor";5000;pinjam', '2026-12-07;08:00;Pengeluaran;Makan;"Riski; kantor";;5000;soto'])
    // Excel only reads accents and emoji right with the mark at the start.
    expect(new Uint8Array(await (await makeExport('csv', input, madeAt)).arrayBuffer()).slice(0, 3)).toEqual(new Uint8Array([0xef, 0xbb, 0xbf]))
  })

  it('puts the same transactions in a PDF', async () => {
    const [page] = await readPdf(new Uint8Array(await (await makeExport('pdf', forCash, madeAt)).arrayBuffer()))
    expect(page).toEqual(expect.arrayContaining(['Semua waktu (5 Okt 2026 – 10 Des 2026)', '31 Des 2026, 08.15', 'Transaksi (2)', 'isi saldo', '+Rp 5.000', 'kopi', '-Rp 5.000']))
    expect(page).not.toContain('biaya')
  })
})
