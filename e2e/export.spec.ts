import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { addShareMenu, allData, button, main, pickFile, reach, withoutShareMenu } from './helpers.ts'
import { readPdf } from './readPdf.ts'
import { expect, test } from './test.ts'

// Everything here is made up. Today is 20 December 2026 and the payday is the 25th, so this period
// runs from 25 November to 24 December, and the one before it from 25 October to 24 November.

const wallet = { type: 'bank', color: '#2563eb', icon: 'landmark', initialDate: '2026-10-01', includeInTotal: true, archived: false, createdAt: 0 }
const WALLETS = [
  { ...wallet, id: 'cash', name: 'Cash', type: 'cash', initialBalance: 500_000 },
  { ...wallet, id: 'bca', name: 'BCA', initialBalance: 5_000_000 },
  { ...wallet, id: 'gopay', name: 'GoPay', type: 'ewallet', initialBalance: 100_000, initialDate: '2026-12-05' },
  { ...wallet, id: 'ovo', name: 'OVO', type: 'ewallet', initialBalance: 75_000, archived: true },
].map((one, order) => ({ ...one, order }))
const CATEGORIES = [
  { id: 'cat-salary', name: 'Gaji', kind: 'income' },
  ...[['cat-food', 'Makan & Minum'], ['cat-care', 'Perawatan Diri & Pakaian'], ['cat-housing', 'Tempat Tinggal'], ['cat-admin-fee', 'Biaya Admin'], ['cat-other-expense', 'Lainnya']].map(([id, name]) => ({ id, name, kind: 'expense' })),
].map((category, order) => ({ ...category, icon: 'ellipsis', color: '#78716c', isDefault: true, archived: false, order, createdAt: 0 }))

let made = 0
const tx = (type: string, amount: number, walletId: string, date: string, extra: object = {}) => ({ id: `tx-${++made}`, type, amount, walletId, date, time: '12:00', note: '', createdAt: made, updatedAt: made, ...extra })
const TRANSACTIONS = [
  tx('expense', 75_000, 'ovo', '2026-11-10', { categoryId: 'cat-food', note: 'Makan malam keluarga' }),
  tx('income', 8_000_000, 'bca', '2026-11-25', { categoryId: 'cat-salary', time: '09:00' }),
  tx('transfer', 400_000, 'bca', '2026-12-06', { id: 'top-up', toWalletId: 'gopay' }),
  tx('expense', 2_500, 'bca', '2026-12-06', { categoryId: 'cat-admin-fee', linkedId: 'top-up', note: 'Biaya admin transfer' }),
  tx('expense', 34_000, 'gopay', '2026-12-07', { categoryId: 'cat-food', note: 'Nasi goreng 🍳 (pedas)' }),
  tx('expense', 750_000, 'bca', '2026-12-08', { categoryId: 'cat-care', note: 'Sepatu lari' }),
  tx('refund', 50_000, 'bca', '2026-12-09', { categoryId: 'cat-care', note: '=diskon toko' }),
  tx('adjustment', -5_000, 'cash', '2026-12-10', { note: 'Penyesuaian saldo' }),
  tx('expense', 1_500_000, 'bca', '2026-12-22', { categoryId: 'cat-housing', note: 'Kos' }),
]

/** Opens the app with these transactions, restored from a backup of ten days ago the way a new phone does it. */
async function start(page: Page, transactions: object[] = TRANSACTIONS, wallets: object[] = WALLETS) {
  await page.clock.install({ time: new Date('2026-12-20T08:15:00+07:00') })
  await withoutShareMenu(page)
  await page.goto('/')
  await button(page, 'Pulihkan data').click()
  const settings = Object.entries({ onboarded: true, monthStartDay: 25, paydayWeekend: 'none', paydayPromptDone: true }).map(([key, value]) => ({ key, value }))
  const data = { wallets, categories: CATEGORIES, transactions, budgets: [], recurring: [], recurringOccurrences: [], reminders: [], settings }
  const backup = { app: 'money-tracker', schemaVersion: 1, exportedAt: '2026-12-10T08:00:00+07:00', data }
  await pickFile(page, { name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
  await button(page, 'Ganti data dengan backup').click()
  await expect(page.getByText('Data berhasil dipulihkan')).toBeVisible()
}

const kind = (page: Page, name: 'JSON' | 'CSV' | 'PDF') => page.getByRole('radio', { name: new RegExp(`\\(${name}\\)`) })
const field = (page: Page, label: string) => page.getByRole('button', { name: new RegExp(`^${label}`) })
const makeButton = (page: Page, name: 'CSV' | 'PDF') => button(page, name === 'CSV' ? 'Buat tabel CSV' : 'Buat laporan PDF')
const count = (page: Page, text: string) => expect(page.getByText(text, { exact: true })).toBeVisible()

async function choose(page: Page, label: 'Periode' | 'Dompet', name: string) {
  await field(page, label).click()
  await page.getByRole('option', { name }).click()
  await expect(page.getByRole('option')).toHaveCount(0)
}

/** Makes the file and downloads it. */
async function save(page: Page, name: 'CSV' | 'PDF') {
  await makeButton(page, name).click()
  const started = page.waitForEvent('download')
  await button(page, 'Unduh').click()
  const file = await started
  await button(page, 'Tutup').click()
  return { name: file.suggestedFilename(), content: await readFile(await file.path()) }
}

/** Everything in a PDF in a row, and a piece of that row. */
const pdfTexts = async (content: Buffer) => ` | ${(await readPdf(new Uint8Array(content))).flat().join(' | ')} | `
const row = (...cells: string[]) => ` | ${cells.join(' | ')} | `

test('a full backup comes first, and a table or report only takes the period and wallet that are chosen', async ({ page }) => {
  await start(page)
  await page.getByRole('link', { name: 'Lainnya' }).click()
  await page.getByRole('link', { name: /Backup/ }).click()
  await expect(kind(page, 'JSON')).toBeChecked()
  await expect(page.getByRole('button', { name: /Backup sekarang/ })).toBeVisible()
  await expect(field(page, 'Periode')).toHaveCount(0)

  await kind(page, 'CSV').check()
  await expect(page.getByRole('button', { name: /Backup sekarang/ })).toBeHidden()
  await expect(page.getByText('File ini tidak dilindungi password: siapa pun yang memegangnya bisa membacanya.')).toBeVisible()
  await expect(page.getByText('Desember 2026 (25 Nov – 24 Des)')).toBeVisible()
  await count(page, '8 transaksi masuk ke file ini, 1 di antaranya terjadwal.')

  // One wallet: transfers to and from it, and the admin fee that it paid.
  await choose(page, 'Dompet', 'GoPay')
  await count(page, '2 transaksi masuk ke file ini.')
  await choose(page, 'Dompet', 'BCA')
  await count(page, '6 transaksi masuk ke file ini, 1 di antaranya terjadwal.')
  const { name, content } = await save(page, 'CSV')
  expect(name).toBe('money-tracker-transaksi-2026-12-20 0815.csv')
  expect(content.toString('utf8').replace('﻿', '').trimEnd().split('\r\n')).toEqual([
    'tanggal;jam;jenis;kategori;dompet;dompet tujuan;nominal;catatan',
    '2026-11-25;09:00;Pemasukan;Gaji;BCA;;8000000;',
    '2026-12-06;12:00;Transfer;;BCA;GoPay;400000;',
    '2026-12-06;12:00;Pengeluaran;Biaya Admin;BCA;;2500;Biaya admin transfer',
    '2026-12-08;12:00;Pengeluaran;Perawatan Diri & Pakaian;BCA;;750000;Sepatu lari',
    "2026-12-09;12:00;Refund;Perawatan Diri & Pakaian;BCA;;50000;'=diskon toko",
    '2026-12-22;12:00;Pengeluaran;Tempat Tinggal;BCA;;1500000;Kos',
  ])

  // An archived wallet still has its old transactions, and says that it is one.
  await field(page, 'Dompet').click()
  await expect(page.getByRole('option', { name: 'OVO' })).toContainText('arsip')
  await expect(page.getByRole('option', { name: 'BCA' })).not.toContainText('arsip')
  await page.getByRole('option', { name: 'OVO' }).click()
  await count(page, 'Tidak ada transaksi di rentang ini')
  await expect(makeButton(page, 'CSV')).toBeDisabled()
  await choose(page, 'Periode', 'Periode sebelumnya')
  await expect(page.getByText('November 2026 (25 Okt – 24 Nov)')).toBeVisible()
  await count(page, '1 transaksi masuk ke file ini.')
  await expect(makeButton(page, 'CSV')).toBeEnabled()

  // The other kinds keep these choices.
  await kind(page, 'JSON').check()
  await kind(page, 'PDF').check()
  await expect(field(page, 'Periode')).toContainText('Periode sebelumnya')
  await expect(field(page, 'Dompet')).toContainText('OVO')
  await choose(page, 'Dompet', 'Semua dompet')
  await choose(page, 'Periode', 'Semua waktu')
  await count(page, '9 transaksi masuk ke file ini, 1 di antaranya terjadwal.')

  // Your own dates start from the ones that were there. A file belongs to the choices it was made with.
  await choose(page, 'Periode', 'Pilih tanggal')
  await expect(page.getByLabel('Dari')).toHaveValue('2026-10-01')
  await expect(page.getByLabel('Sampai')).toHaveValue('2026-12-22')
  await page.getByLabel('Dari').fill('2026-12-07')
  await makeButton(page, 'PDF').click()
  await expect(button(page, 'Unduh')).toBeVisible()
  await page.getByLabel('Sampai').fill('2026-12-09')
  await count(page, '3 transaksi masuk ke file ini.')
  await expect(button(page, 'Unduh')).toHaveCount(0)
  await page.getByLabel('Dari').fill('2026-12-10')
  await count(page, 'Tidak ada transaksi di rentang ini')
  await expect(makeButton(page, 'PDF')).toBeDisabled()
})

test('the report has the numbers of the other screens, for all wallets and for one', async ({ page }) => {
  await start(page)
  await expect(main(page)).toContainText('Saldo totalRp 12.858.500')
  const LISTS = [
    {
      wallet: undefined,
      period: ['Rp 5.500.000', 'Pemasukan+Rp 8.000.000Pengeluaran-Rp 736.500', 'Rp 12.858.500'],
      spending: ['95% dari total', 'Rp 700.000', '5% dari total', 'Rp 34.000', '<1% dari total', 'Rp 2.500'],
      summary: row('Ringkasan', 'Saldo awal', 'Rp 5.500.000', 'Pemasukan', '+Rp 8.000.000', 'Pengeluaran', '-Rp 736.500', 'Saldo awal dompet', 'GoPay', '+Rp 100.000', 'Penyesuaian saldo', '-Rp 5.000', 'Saldo akhir', 'Sampai hari ini, 20 Des 2026', 'Rp 12.858.500'),
      shares: row('Kategori', 'Porsi', 'Nominal', 'Perawatan Diri & Pakaian', '95%', 'Rp 700.000', 'Makan & Minum', '5%', 'Rp 34.000', 'Biaya Admin', '<1%', 'Rp 2.500', 'Total', '100%', 'Rp 736.500'),
      balances: row('Saldo per dompet hari ini (20 Des 2026)', 'Cash', 'Rp 495.000', 'BCA', 'Rp 11.897.500', 'GoPay', 'Rp 466.000', 'Saldo total', 'Rp 12.858.500', 'Transaksi (8)'),
      rows: [row('6 Des 2026 12:00', 'Transfer', 'BCA ke GoPay', 'Rp 400.000'), row('7 Des 2026 12:00', 'Makan & Minum', 'GoPay', 'Nasi goreng (pedas)', '-Rp 34.000'), row('22 Des 2026 12:00', 'Terjadwal', 'Tempat Tinggal', 'BCA', 'Kos', '-Rp 1.500.000')],
    },
    {
      wallet: { id: 'gopay', name: 'GoPay' },
      period: ['Rp 0', 'Pemasukan+Rp 0Pengeluaran-Rp 34.000', 'Rp 466.000'],
      spending: ['Rp 34.000'],
      summary: row('Ringkasan', 'Saldo awal', 'Rp 0', 'Pemasukan', 'Rp 0', 'Pengeluaran', '-Rp 34.000', 'Transfer masuk', '+Rp 400.000', 'Transfer keluar', 'Rp 0', 'Saldo awal dompet', 'GoPay', '+Rp 100.000', 'Saldo akhir', 'Sampai hari ini, 20 Des 2026', 'Rp 466.000'),
      shares: row('Makan & Minum', '100%', 'Rp 34.000', 'Total', '100%', 'Rp 34.000'),
      balances: row('Saldo per dompet hari ini (20 Des 2026)', 'GoPay', 'Rp 466.000', 'Transaksi (2)'),
      rows: [row('6 Des 2026 12:00', 'Transfer', 'BCA ke GoPay', '+Rp 400.000')],
    },
  ]
  for (const { wallet, period, spending, summary, shares, balances, rows } of LISTS) {
    // Riwayat has the balances of this period, and Statistik what went to each category.
    await page.goto(`/riwayat${wallet ? `?wallet=${wallet.id}` : ''}`)
    const card = main(page).locator('.card').filter({ hasText: 'Saldo akhir' })
    for (const text of period) await expect(card).toContainText(text)
    await page.goto(`/statistik?view=month${wallet ? `&wallet=${wallet.id}` : ''}`)
    await expect(main(page)).toContainText('Desember 2026')
    for (const amount of spending) await expect(main(page)).toContainText(amount)

    await page.goto('/lainnya/backup')
    await kind(page, 'PDF').check()
    if (wallet) await choose(page, 'Dompet', wallet.name)
    const { name, content } = await save(page, 'PDF')
    expect(name).toMatch(/^money-tracker-laporan-2026-12-20 08\d\d\.pdf$/)
    const report = await pdfTexts(content)
    expect(report).toContain(row('Laporan keuangan', 'Periode', 'Desember 2026 (25 Nov – 24 Des)', 'Dompet', wallet?.name ?? 'Semua dompet', 'Dibuat'))
    for (const part of [summary, shares, balances, ...rows]) expect(report).toContain(part)
  }
})

test('an old transaction with a strange year is in the files of all time', async ({ page }) => {
  // No form takes this year any more, but a backup of an older version can have it.
  await start(page, [...TRANSACTIONS, tx('expense', 10_000, 'cash', '0202-12-04', { categoryId: 'cat-food', note: 'Salah ketik' })])
  await page.goto('/lainnya/backup')
  await kind(page, 'CSV').check()
  await choose(page, 'Periode', 'Semua waktu')
  await count(page, '10 transaksi masuk ke file ini, 1 di antaranya terjadwal.')
  expect((await save(page, 'CSV')).content.toString('utf8')).toContain('0202-12-04;12:00;Pengeluaran;Makan & Minum;Cash;;10000;Salah ketik')
  await kind(page, 'PDF').check()
  const report = await pdfTexts((await save(page, 'PDF')).content)
  expect(report).toContain(row('4 Des 202 12:00', 'Makan & Minum', 'Cash', 'Salah ketik', '-Rp 10.000'))
  // It is from before the opening balance of its wallet, so it changes no balance.
  expect(report).toContain('Sebelum saldo awal dompet')
})

test('the report of all time starts at zero, and one of 1.000 transactions has them all', async ({ page }) => {
  const many = Array.from({ length: 1000 }, (_, i) => tx('expense', 1_000 + i, 'bca', `2026-1${i % 2}-${String(1 + (i % 28)).padStart(2, '0')}`, { categoryId: 'cat-food', note: `Belanja ${i} 🛒` }))
  await start(page, [...TRANSACTIONS, ...many])
  await page.goto('/lainnya/backup')
  await kind(page, 'PDF').check()
  await choose(page, 'Periode', 'Semua waktu')
  await count(page, '1009 transaksi masuk ke file ini, 1 di antaranya terjadwal.')
  const { content } = await save(page, 'PDF')
  const report = await pdfTexts(content)
  // 1.000 + 1.001 + … + 1.999 = 1.499.500, on top of what was spent already.
  expect(report).toContain(row('Saldo awal', 'Rp 0', 'Pemasukan', '+Rp 8.000.000', 'Pengeluaran', '-Rp 2.311.000', 'Saldo awal dompet', 'Cash, BCA, GoPay, OVO', '+Rp 5.675.000', 'Penyesuaian saldo', '-Rp 5.000', 'Saldo akhir', 'Sampai hari ini, 20 Des 2026', 'Rp 11.359.000'))
  for (const { note, amount } of many) expect(report).toContain(row('Makan & Minum', 'BCA', note.replace(' 🛒', ''), `-Rp ${(amount / 1000).toFixed(3)}`))
  const pages = (await readPdf(new Uint8Array(content))).length
  expect(report).toContain(row(`Halaman ${pages} dari ${pages}`))
})

test('Riwayat and Statistik pass on their dates and wallet, and Riwayat says which filters do not count', async ({ page }) => {
  await start(page)
  const link = page.getByRole('banner').getByRole('link')
  const note = page.getByText(/^Filter .* di Riwayat tidak dipakai di sini/)
  const passedOn = async (choices: { period: string; from?: string; to?: string; wallet: string; count: string }) => {
    await link.click()
    await expect(kind(page, 'CSV')).toBeChecked()
    await expect(field(page, 'Periode')).toContainText(choices.period)
    if (choices.from) await expect(page.getByLabel('Dari')).toHaveValue(choices.from)
    if (choices.to) await expect(page.getByLabel('Sampai')).toHaveValue(choices.to)
    await expect(field(page, 'Dompet')).toContainText(choices.wallet)
    await count(page, choices.count)
  }

  await page.goto('/riwayat')
  await passedOn({ period: 'Pilih tanggal', from: '2026-11-25', to: '2026-12-24', wallet: 'Semua dompet', count: '8 transaksi masuk ke file ini, 1 di antaranya terjadwal.' })
  await expect(note).toHaveCount(0)
  await page.goto('/riwayat?wallet=bca&from=2026-12-08&to=2026-12-09')
  await passedOn({ period: 'Pilih tanggal', from: '2026-12-08', to: '2026-12-09', wallet: 'BCA', count: '2 transaksi masuk ke file ini.' })
  await expect(note).toHaveCount(0)
  await page.goto('/riwayat?periode=semua&q=sepatu&type=expense')
  await expect(page.getByText('1 catatan')).toBeVisible()
  await passedOn({ period: 'Semua waktu', wallet: 'Semua dompet', count: '9 transaksi masuk ke file ini, 1 di antaranya terjadwal.' })
  await expect(note).toHaveText('Filter pencarian dan jenis di Riwayat tidak dipakai di sini. File ini berisi semua transaksi dari periode dan dompet yang dipilih di atas.')
  await kind(page, 'PDF').check()
  await expect(note).toBeVisible()
  await kind(page, 'JSON').check()
  await expect(note).toHaveCount(0)
  await page.goto('/riwayat?cat=cat-food&min=10000')
  await passedOn({ period: 'Pilih tanggal', from: '2026-11-25', to: '2026-12-24', wallet: 'Semua dompet', count: '8 transaksi masuk ke file ini, 1 di antaranya terjadwal.' })
  await expect(note).toContainText('Filter kategori dan nominal di Riwayat')

  await page.goto('/statistik')
  await button(page, 'Bulanan').click()
  await choose(page, 'Dompet', 'GoPay')
  await passedOn({ period: 'Pilih tanggal', from: '2026-11-25', to: '2026-12-24', wallet: 'GoPay', count: '2 transaksi masuk ke file ini.' })
  await expect(note).toHaveCount(0)
  await page.goto('/statistik')
  await passedOn({ period: 'Pilih tanggal', from: '2026-12-14', to: '2026-12-20', wallet: 'Semua dompet', count: 'Tidak ada transaksi di rentang ini' })
})

test('a table and a report are shared like a backup, but never count as one', async ({ page }) => {
  const menu = await addShareMenu(page)
  await start(page)
  await expect(page.getByText('Backup terakhir 10 hari lalu')).toBeVisible()
  await page.goto('/lainnya/backup')
  await expect(page.getByText('Terakhir: 10 Des 2026')).toBeVisible()
  const before = await allData(page)

  const FILES = [
    { name: 'CSV', shared: { fields: ['files'], name: expect.stringMatching(/^money-tracker-transaksi-2026-12-20 08\d\d\.csv$/), type: 'text/csv' } },
    { name: 'PDF', shared: { fields: ['files'], name: expect.stringMatching(/^money-tracker-laporan-2026-12-20 08\d\d\.pdf$/), type: 'application/pdf' } },
  ] as const
  for (const { name, shared } of FILES) {
    menu.opened.length = 0
    await kind(page, name).check()
    await makeButton(page, name).click()
    // Closing the menu keeps the file.
    menu.ends = 'AbortError'
    await button(page, 'Bagikan').click()
    await expect.poll(() => menu.opened.length).toBe(1)
    await expect(button(page, 'Bagikan')).not.toHaveAttribute('aria-busy')
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(page.getByRole('status')).toHaveCount(0)
    menu.ends = ''
    await button(page, 'Bagikan').click()
    await expect(page.getByText('File sudah dibagikan')).toBeVisible()
    await expect(makeButton(page, name)).toBeVisible()
    expect(menu.opened).toHaveLength(2)
    expect(menu.opened[1]).toEqual(menu.opened[0])
    expect(menu.opened[0]).toMatchObject(shared)

    // A browser that refuses it downloads it.
    await makeButton(page, name).click()
    menu.ends = 'NotAllowedError'
    const started = page.waitForEvent('download')
    await button(page, 'Bagikan').click()
    expect((await started).suggestedFilename()).toEqual(shared.name)
    await expect(page.getByText('Browser ini tidak mau membagikan file ini, jadi filenya diunduh. Cek apakah filenya ada di folder unduhan.')).toBeVisible()
    await button(page, 'Tutup').click()
  }

  await expect(button(page, 'Sudah tersimpan')).toHaveCount(0)
  expect(await allData(page)).toEqual(before)
  await kind(page, 'JSON').check()
  await expect(page.getByText('Terakhir: 10 Des 2026')).toBeVisible()
  await page.goto('/')
  await expect(page.getByText('Backup terakhir 10 hari lalu')).toBeVisible()
})

test('the part that makes a PDF comes with the first PDF, and without it the choices stay', async ({ page }) => {
  const loaded: string[] = []
  page.on('request', (request) => loaded.push(request.url()))
  const pdfPart = /\/reportPdf-[^/]*\.js$/
  await start(page)
  await page.goto('/lainnya/backup')
  await kind(page, 'CSV').check()
  await save(page, 'CSV')
  await kind(page, 'PDF').check()
  await choose(page, 'Periode', 'Periode sebelumnya')
  await choose(page, 'Dompet', 'OVO')
  expect(loaded.filter((url) => url.includes('BackupPage'))).not.toEqual([])
  expect(loaded.filter((url) => pdfPart.test(url))).toEqual([])

  await page.route(pdfPart, (route) => route.abort())
  await makeButton(page, 'PDF').click()
  const failed = page.getByRole('alert').filter({ hasText: 'File gagal dibuat, dan pilihanmu tidak berubah.' })
  await expect(failed).toBeVisible()
  expect(loaded.filter((url) => pdfPart.test(url))).toHaveLength(1)
  await expect(kind(page, 'PDF')).toBeChecked()
  await expect(field(page, 'Periode')).toContainText('Periode sebelumnya')
  await expect(field(page, 'Dompet')).toContainText('OVO')
  await count(page, '1 transaksi masuk ke file ini.')

  await page.unroute(pdfPart)
  const { content } = await save(page, 'PDF')
  await expect(failed).toHaveCount(0)
  expect(await pdfTexts(content)).toContain(row('10 Nov 2026 12:00', 'Makan & Minum', 'OVO', 'Makan malam keluarga', '-Rp 75.000'))
})

test('Pulihkan says why a table or a report cannot be restored', async ({ page }) => {
  await start(page)
  await page.goto('/lainnya/backup')
  // The phone has to offer these files too, or there is nothing to explain.
  await expect(page.getByLabel('Pilih file backup')).toHaveAttribute('accept', /\.json.*\.csv.*\.pdf/)
  const before = await allData(page)
  for (const { name, why } of [{ name: 'CSV', why: 'Ini tabel CSV, bukan backup.' }, { name: 'PDF', why: 'Ini laporan PDF, bukan backup.' }] as const) {
    await kind(page, name).check()
    const file = await save(page, name)
    await pickFile(page, { name: file.name, mimeType: '', buffer: file.content })
    await expect(page.getByRole('alert')).toContainText(why)
    await expect(page.getByRole('alert')).toContainText('Pilih file backup .json dari Money Tracker.')
    await expect(button(page, 'Ganti data dengan backup')).toHaveCount(0)
  }
  expect(await allData(page)).toEqual(before)
})

for (const width of [320, 360]) {
  test(`the export fits a ${width} px wide phone`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 })
    await start(page, TRANSACTIONS, WALLETS.map((w) => ({ ...w, name: `${w.name} Tabungan Pendidikan Anak` })))
    await page.goto('/riwayat?wallet=bca&q=a&type=expense&min=1&cat=cat-care')
    await page.getByRole('banner').getByRole('link').click()
    await expect(page.getByText(/^Filter pencarian, jenis, kategori, dan nominal/)).toBeVisible()
    expect(await reach(page)).toBe(width)
    await kind(page, 'PDF').check()
    await makeButton(page, 'PDF').click()
    // The page moves, so that the file and what to do with it are in sight.
    await expect(button(page, 'Unduh')).toBeInViewport({ ratio: 1 })
    await expect(page.getByText(/^money-tracker-laporan-/)).toBeInViewport({ ratio: 1 })
    expect(await reach(page)).toBe(width)
    await button(page, 'Unduh').click()
    await expect(button(page, 'Unduh lagi')).toBeVisible()
    expect(await reach(page)).toBe(width)
  })
}
