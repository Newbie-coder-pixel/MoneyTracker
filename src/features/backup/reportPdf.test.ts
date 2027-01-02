import { afterEach, describe, expect, it } from 'vitest'
import { readPdf } from '../../../e2e/readPdf.ts'
import type { Category, Transaction, Wallet } from '../../db/types'
import { setLang } from '../../i18n'
import { en } from '../../i18n/messages/en'
import { id } from '../../i18n/messages/id'
import { computeBalances, totalBalance } from '../../lib/balance'
import { formatRupiah, formatSignedRupiah } from '../../lib/money'
import { pdfText } from '../../lib/pdfText'
import { summarizeRange } from '../../lib/periodSummary'
import { expenseByCategory } from '../../lib/stats'
import { reportPdf, type ReportInput } from './reportPdf'

afterEach(() => setLang('id'))

const wallet = (id: string, name: string, initialBalance: number, extra: Partial<Wallet> = {}): Wallet => ({
  id,
  name,
  type: 'bank',
  color: '#000000',
  icon: 'wallet',
  initialBalance,
  initialDate: '2026-10-01',
  includeInTotal: true,
  archived: false,
  order: 0,
  createdAt: 0,
  ...extra,
})
const category = (id: string, name: string): Category => ({ id, name, kind: 'expense', icon: 'ellipsis', color: '#000000', isDefault: true, archived: false, order: 0, createdAt: 0 })
const wallets = [wallet('bca', 'BCA', 2_000_000), wallet('gopay', 'GoPay 💚', 100_000), wallet('dana', 'DANA', 300_000, { initialDate: '2026-12-10' }), wallet('old', 'OVO', 0, { archived: true })]
const categories = [category('food', 'Makan & Minum'), category('shop', 'Belanja'), category('fee', 'Biaya Admin'), category('salary', 'Gaji')]

let made = 0
const tx = (type: Transaction['type'], amount: number, walletId: string, date: string, extra: Partial<Transaction> = {}): Transaction => ({
  id: `tx-${++made}`,
  type,
  amount,
  walletId,
  date,
  time: '12:00',
  note: '',
  createdAt: made,
  updatedAt: made,
  ...(type === 'expense' || type === 'refund' ? { categoryId: 'food' } : type === 'income' ? { categoryId: 'salary' } : {}),
  ...extra,
})
const transactions = [
  tx('expense', 150_000, 'bca', '2026-11-20'),
  tx('income', 6_000_000, 'bca', '2026-12-01', { note: 'Gaji Desember' }),
  tx('expense', 750_000, 'bca', '2026-12-03', { categoryId: 'shop', note: 'Sepatu' }),
  tx('refund', 50_000, 'bca', '2026-12-04', { categoryId: 'shop' }),
  tx('transfer', 400_000, 'bca', '2026-12-05', { id: 'top-up', toWalletId: 'gopay' }),
  tx('expense', 2_500, 'bca', '2026-12-05', { categoryId: 'fee', linkedId: 'top-up', note: 'Biaya admin transfer' }),
  tx('expense', 34_000, 'gopay', '2026-12-06', { note: 'Nasi goreng 🍳 (pedas) 🌶️🌶️' }),
  tx('adjustment', -5_000, 'gopay', '2026-12-07', { note: 'Penyesuaian saldo' }),
  tx('expense', 900_000, 'bca', '2026-12-31', { note: 'Kos bulan depan' }),
]
const december = { start: '2026-12-01', end: '2026-12-31' }
const input: ReportInput = { wallets, categories, transactions, selection: december, period: 'Desember 2026', today: '2026-12-30', madeAt: new Date(2026, 11, 30, 8, 15) }

const read = (changes: Partial<ReportInput> = {}) => readPdf(new Uint8Array(reportPdf({ ...input, ...changes })))
/** All texts in a row, so that a table row can be looked up as one piece. */
const flat = (pages: string[][]) => ` | ${pages.flat().join(' | ')} | `
const row = (...cells: string[]) => ` | ${cells.join(' | ')} | `

describe('the PDF report (FR-9.8)', () => {
  it('has the totals of the app, for all wallets and for one', async () => {
    for (const walletId of [undefined, 'bca', 'gopay']) {
      const text = flat(await read({ selection: { ...december, walletId } }))
      const { opening, income, expense, closing } = summarizeRange(wallets, transactions, december, input.today, walletId)
      expect(text).toContain(row('Ringkasan', 'Saldo awal', formatRupiah(opening), 'Pemasukan', formatSignedRupiah(income), 'Pengeluaran', formatSignedRupiah(0 - expense)))
      expect(text).toContain(row('Saldo akhir', 'Sampai hari ini, 30 Des 2026', formatRupiah(closing)))

      const spending = expenseByCategory(transactions, december, input.today, { walletId })
      const names: Record<string, string> = { food: 'Makan & Minum', shop: 'Belanja', fee: 'Biaya Admin' }
      const shares = spending.flatMap((s) => [names[s.categoryId], `${Math.round((s.amount / expense) * 100) || '<1'}%`, formatRupiah(s.amount)])
      expect(text).toContain(row('Pengeluaran per kategori', 'Kategori', 'Porsi', 'Nominal', ...shares, 'Total', '100%', formatRupiah(expense)))

      const balances = computeBalances(wallets, transactions, input.today)
      const now = walletId ? [] : ['Saldo total', formatRupiah(totalBalance(wallets, balances))]
      const each = [['bca', 'BCA'], ['gopay', 'GoPay'], ['dana', 'DANA']].filter(([id]) => !walletId || id === walletId).flatMap(([id, name]) => [name, formatRupiah(balances.get(id)!)])
      expect(text).toContain(row('Saldo per dompet hari ini (30 Des 2026)', ...each, ...now, walletId === 'gopay' ? 'Transaksi (3)' : `Transaksi (${walletId ? 6 : 8})`))
    }
  })

  it('says what it is about, and counts the lines in between by name', async () => {
    const all = flat(await read())
    expect(all).toContain(row('Laporan keuangan', 'Periode', 'Desember 2026', 'Dompet', 'Semua dompet', 'Dibuat', '30 Des 2026, 08.15'))
    expect(all).toContain(row('Saldo awal dompet', 'DANA', '+Rp 300.000', 'Penyesuaian saldo', '-Rp 5.000', 'Saldo akhir'))
    expect(all).not.toContain('Transfer masuk')

    const one = flat(await read({ selection: { ...december, walletId: 'gopay' } }))
    expect(one).toContain(row('Dompet', 'GoPay', 'Dibuat'))
    expect(one).toContain(row('Transfer masuk', '+Rp 400.000', 'Transfer keluar', 'Rp 0', 'Penyesuaian saldo', '-Rp 5.000', 'Saldo akhir'))
  })

  it('lists the transactions, with a transfer as money in or out of the selected wallet', async () => {
    const all = flat(await read())
    expect(all).toContain(row('Tanggal', 'Kategori', 'Dompet', 'Catatan', 'Nominal', '1 Des 2026 12:00', 'Gaji', 'BCA', 'Gaji Desember', '+Rp 6.000.000'))
    expect(all).toContain(row('4 Des 2026 12:00', 'Refund Belanja', 'BCA', '+Rp 50.000', '5 Des 2026 12:00', 'Transfer', 'BCA ke GoPay', 'Rp 400.000', '5 Des 2026 12:00', 'Biaya Admin', 'BCA', 'Biaya admin transfer', '-Rp 2.500'))
    expect(flat(await read({ selection: { ...december, walletId: 'bca' } }))).toContain(row('Transfer', 'BCA ke GoPay', '-Rp 400.000'))
    expect(flat(await read({ selection: { ...december, walletId: 'gopay' } }))).toContain(row('Transfer', 'BCA ke GoPay', '+Rp 400.000'))
  })

  it('lists what is dated after today as "Terjadwal"', async () => {
    const text = flat(await read())
    expect(text).toContain(row('Transaksi (8)', 'Transaksi "Terjadwal" baru dihitung setelah tanggalnya tiba.'))
    expect(text).toContain(row('31 Des 2026 12:00', 'Terjadwal', 'Makan & Minum', 'BCA', 'Kos bulan depan', '-Rp 900.000'))
    const later = flat(await read({ today: '2026-12-31' }))
    expect(later).not.toContain('Terjadwal')
    expect(later).not.toContain('Sampai hari ini')
    expect(later).toContain(row('Pengeluaran', '-Rp 1.636.500'))
  })

  it('has what is owed in a line, in words and in the list, and a report for one person (FR-11.7)', async () => {
    const person = (id: string, name: string, extra: Partial<Wallet> = {}) => wallet(id, name, 0, { type: 'person', initialDate: '2000-01-01', includeInTotal: false, ...extra })
    const people = [wallets[0], person('riski', 'Riski 🏍️'), person('dina', 'Dina', { initialBalance: -30_000, initialDate: '2026-12-01' }), person('adi', 'Adi')]
    const between = (amount: number, walletId: string, toWalletId: string, date: string) => tx('transfer', amount, walletId, date, { toWalletId })
    const lent = [between(300_000, 'bca', 'riski', '2026-12-02'), between(100_000, 'riski', 'bca', '2026-12-10'), tx('expense', 50_000, 'dina', '2026-12-11', { note: 'Soto' })]
    const look = async (walletId?: string, more: Partial<ReportInput> = {}) => flat(await read({ wallets: people, transactions: lent, selection: { ...december, walletId }, ...more }))

    const all = await look()
    expect(all).toContain(row('Pengeluaran', '-Rp 50.000', 'Utang piutang', 'Yang dipinjamkan, dibayar kembali, atau dibayarkan orang lain', '-Rp 150.000', 'Saldo akhir', 'Sampai hari ini, 30 Des 2026', 'Rp 1.800.000'))
    expect(all).toContain(row('BCA', 'Rp 1.800.000', 'Saldo total', 'Rp 1.800.000', 'Utang piutang hari ini (30 Des 2026)', 'Riski', 'berutang ke kamu Rp 200.000', 'Dina', 'kamu berutang Rp 80.000', 'Transaksi (3)'))
    expect(all).toContain(row('2 Des 2026 12:00', 'Utang piutang', 'BCA ke Riski', '-Rp 300.000', '10 Des 2026 12:00', 'Utang piutang', 'Riski ke BCA', '+Rp 100.000', '11 Des 2026 12:00', 'Makan & Minum', 'Dina', 'Soto', '-Rp 50.000'))

    const riski = await look('riski')
    expect(riski).toContain(row('Orang', 'Riski', 'Dibuat'))
    expect(riski).toContain(row('Saldo awal', 'Tidak ada utang dengan Riski', 'Rp 0', 'Pemasukan', 'Rp 0', 'Pengeluaran', 'Rp 0', 'Uang ke Riski', '+Rp 300.000', 'Uang dari Riski', '-Rp 100.000', 'Saldo akhir', 'Riski berutang ke kamu Rp 200.000. Sampai hari ini, 30 Des 2026', 'Rp 200.000'))
    expect(riski).toContain(row('Belum ada pengeluaran di periode ini.', 'Utang piutang hari ini (30 Des 2026)', 'Riski', 'berutang ke kamu Rp 200.000', 'Transaksi (2)'))
    expect(riski).not.toContain('Saldo per dompet')
    expect(await look('dina', { today: '2026-12-31' })).toContain(row('Utang sebelumnya', '-Rp 30.000', 'Saldo akhir', 'Kamu berutang ke Dina Rp 80.000', '-Rp 80.000'))
    expect(await look('adi')).toContain(row('Utang piutang hari ini (30 Des 2026)', 'Adi', 'tidak ada utang', 'Transaksi (0)'))

    // Without people nothing of it is there.
    expect(flat(await read())).not.toContain('Utang piutang')
  })

  it('leaves the emoji out of the file, and what is stored as it is', async () => {
    const before = structuredClone({ wallets, categories, transactions })
    const text = flat(await read({ wallets: [...wallets, wallet('party', '🎉🎉', 10_000)] }))
    expect(text).toContain(row('Makan & Minum', 'GoPay', 'Nasi goreng (pedas)', '-Rp 34.000'))
    expect(text).toContain(row('Dompet', 'Rp 10.000'))
    expect(pdfText(text)).toBe(text.trim())
    expect({ wallets, categories, transactions }).toEqual(before)
  })

  it('writes a transaction without a note too, which a restored backup may have', async () => {
    const { note: _, ...bare } = tx('expense', 20_000, 'bca', '2026-12-08')
    expect(flat(await read({ transactions: [bare as Transaction] }))).toContain(row('8 Des 2026 12:00', 'Makan & Minum', 'BCA', '-Rp 20.000'))
  })

  it('writes 1.000 transactions, with the heading of the table and a number on every page', async () => {
    const many = Array.from({ length: 1000 }, (_, i) => tx(i % 10 ? 'expense' : 'income', 1_000 + i, 'bca', `2026-12-${String(1 + (i % 30)).padStart(2, '0')}`, { note: `Catatan nomor ${i}` }))
    const pages = await read({ transactions: many })
    expect(pages.length).toBeGreaterThan(20)
    pages.forEach((page, i) => {
      expect(page.slice(-2)).toEqual(['Money Tracker', `Halaman ${i + 1} dari ${pages.length}`])
      if (i > 0) expect(page.slice(0, 5)).toEqual(['Tanggal', 'Kategori', 'Dompet', 'Catatan', 'Nominal'])
    })
    const texts = new Set(pages.flat())
    for (const { amount, note, type } of many) {
      expect(texts).toContain(note)
      expect(texts).toContain(`${type === 'income' ? '+' : '-'}${formatRupiah(amount)}`)
    }
    expect(texts).toContain('Transaksi (1000)')
    const { closing } = summarizeRange(wallets, many, december, input.today)
    expect(texts).toContain(formatRupiah(closing))
  })

  it('wraps a long note and never breaks an amount', async () => {
    const note = 'Sepatu lari ukuran 42, dikirim dari Bandung, garansi tukar ukuran sampai empat belas hari setelah barang diterima, simpan kotak dan notanya'
    const word = 'x'.repeat(140)
    const largest = [tx('expense', 999_999_999_999, 'bca', '2026-12-01', { note }), tx('income', 999_999_999_999, 'bca', '2026-12-02', { note: word }), tx('income', 999_999_999_999, 'dana', '2026-12-11')]
    const text = (await read({ transactions: largest, wallets: wallets.map((w) => ({ ...w, name: `${w.name} dengan nama yang sangat panjang` })) })).flat()
    for (const amount of ['-Rp 999.999.999.999', '+Rp 999.999.999.999', '+Rp 1.999.999.999.998']) expect(text).toContain(amount)
    expect(text.join(' ')).toContain(note)
    expect(text).not.toContain(note)
    expect(text.join('')).toContain(word)
  })

  it('is in the language of the app, with words that the font can show', async () => {
    setLang('en')
    const text = flat(await read())
    expect(text).toContain(row('Financial report', 'Period', 'Desember 2026', 'Wallet', 'All wallets', 'Made', '30 Dec 2026, 08:15'))
    expect(text).toContain(row('Opening balance', 'Rp 1,950,000', 'Income', '+Rp 6,000,000', 'Expense', '-Rp 736,500'))
    expect(text).toContain(row('Transactions (8)', 'A "Scheduled" transaction counts from its date on.', 'Date'))
    expect(text).toContain(row('Money Tracker', 'Page 1 of 1'))
    for (const { report } of [id, en]) for (const message of Object.values(report)) if (typeof message === 'string') expect(pdfText(message)).toBe(message)
  })

  it('says so when nothing was spent', async () => {
    const text = flat(await read({ transactions: transactions.filter((t) => t.type === 'income') }))
    expect(text).toContain(row('Pengeluaran per kategori', 'Belum ada pengeluaran di periode ini.', 'Saldo per dompet hari ini (30 Des 2026)'))
  })
})
