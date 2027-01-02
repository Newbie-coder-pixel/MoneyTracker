import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { addWallet, backUp, button, deleteAll, download, formClosed, main, onboard, pickFile, putRows, typeAmount, type Data } from './helpers.ts'
import { readPdf } from './readPdf.ts'
import { expect, test } from './test.ts'

// "Utang piutang" (FR-11): a person is a wallet, but what is on it is no money of the user.

const NOON = new Date('2027-01-02T12:00:00+07:00')
const createdAt = NOON.getTime()

const wallet = (id: string, name: string, over: object = {}) => ({
  id, name, type: 'bank', color: '#2563eb', icon: 'landmark', initialBalance: 0, initialDate: '2026-12-01', includeInTotal: true, archived: false, order: 1, createdAt, ...over,
})
const BCA = wallet('bca', 'BCA', { initialBalance: 1_000_000 })
/** With what was owed when they were added: below 0 the user owed it. */
const person = (id: string, name: string, before = 0, over: object = {}) =>
  wallet(id, name, { type: 'person', icon: 'hand-coins', includeInTotal: false, initialBalance: before, initialDate: before ? '2026-12-01' : '2000-01-01', ...over })
const transaction = (id: string, type: string, amount: number, date: string, over: object) => ({ id, type, amount, walletId: 'bca', date, time: '10:00', note: '', createdAt, updatedAt: createdAt, ...over })

async function start(page: Page, data: Data) {
  await page.clock.install({ time: NOON })
  await onboard(page, 0)
  await putRows(page, { wallets: [BCA], ...data })
}

const sheet = (page: Page) => page.getByRole('dialog')
/** What is owed, on someone's page. */
const debt = (page: Page) => page.getByRole('region', { name: 'Utang piutang' })
const note = (page: Page) => page.getByRole('textbox', { name: 'Catatan' })
const next = (page: Page) => button(page, 'Lanjut').click()

/** Adds someone from the list, and ends on their page. Returns its address. */
async function addPerson(page: Page, name: string, answer: () => Promise<void> = async () => {}): Promise<string> {
  await page.goto('/lainnya/utang')
  await page.getByRole('link', { name: 'Tambah' }).click()
  await page.getByLabel('Nama').fill(name)
  await answer()
  await button(page, 'Simpan').click()
  await expect(page.getByText(`${name} ditambahkan`)).toBeVisible()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  return new URL(page.url()).pathname
}

/** One of the actions on someone's page, up to the last step of the form. */
async function move(page: Page, action: string, amount: number) {
  await button(page, action).click()
  await typeAmount(page, amount)
  await next(page)
}

/** Another amount, from the last step and back to it. */
async function changeAmount(page: Page, amount: number) {
  await page.getByRole('button', { name: /^Nominal/ }).click()
  await button(page, 'Reset nominal').click()
  await typeAmount(page, amount)
  await next(page)
}

/** Another wallet or person in the open form. */
async function pick(page: Page, row: 'Dompet' | 'Orang' | 'Dari' | 'Ke', name: string) {
  await sheet(page).getByRole('button', { name: new RegExp(`^${row} `) }).click()
  await page.getByRole('option', { name: new RegExp(`^${name}`) }).click()
  await expect(page.getByRole('option')).toHaveCount(0)
}

/** Looks at the list behind that row: its choices in their order, with the headings between them. */
async function expectChoices(page: Page, row: 'Dompet' | 'Dari' | 'Ke', all: string[]) {
  await sheet(page).getByRole('button', { name: new RegExp(`^${row} `) }).click()
  await expect(page.getByRole('listbox').locator('p, [role="option"]')).toHaveText(all)
  await button(page, 'Batal').click()
  await expect(page.getByRole('option')).toHaveCount(0)
}

async function save(page: Page, label = 'Simpan') {
  await button(page, label).click()
  await formClosed(page)
}

test('the example of the user: a loan, a part of it back, a lunch that someone else pays, and the rest is let go', async ({ page }) => {
  await page.clock.install({ time: NOON })
  await onboard(page, 0)
  await addWallet(page, 'BCA', 1_000_000)
  await page.goto('/lainnya')
  await page.getByRole('link', { name: /^Utang piutang/ }).click()
  await expect(main(page)).toContainText('Belum ada siapa pun.')

  await addPerson(page, 'Riski')
  await expect(debt(page)).toHaveText('Tidak ada utang dengan Riski')
  await move(page, 'Pinjamkan', 300_000)
  await pick(page, 'Dari', 'BCA')
  await save(page)
  await expect(debt(page)).toHaveText('Riski berutang ke kamu Rp 300.000')
  // The wallet that was used last is the one of the user, and never Riski.
  await move(page, 'Terima pembayaran', 100_000)
  await expect(sheet(page).getByRole('button', { name: /^Ke BCA/ })).toBeVisible()
  await save(page)
  await expect(debt(page)).toHaveText('Riski berutang ke kamu Rp 200.000')

  await addPerson(page, 'Dina')
  await page.goto('/?add=expense')
  await button(page, 'Makan & Minum').click()
  await typeAmount(page, 50_000)
  await next(page)
  await pick(page, 'Dompet', 'Dina')
  await note(page).fill('Makan siang')
  await save(page)

  await page.goto('/lainnya/utang')
  await page.getByRole('link', { name: /^Riski/ }).click()
  await button(page, 'Ikhlaskan').click()
  await button(page, 'Sosial & Hadiah').click()
  await next(page)
  await expect(page.getByRole('button', { name: /^Nominal/ })).toContainText('Rp 200.000')
  await note(page).fill('Buat Riski')
  await save(page)
  await expect(debt(page)).toHaveText('Tidak ada utang dengan Riski')

  await page.goto('/')
  await expect(main(page)).toContainText('Saldo totalRp 800.000')
  await expect(main(page)).toContainText('BCARp 800.000')
  await expect(main(page)).toContainText('2 akun aktif')
  await expect(main(page).getByRole('link', { name: /^(Piutang|Utang)/ })).toHaveText('Utang ke orang Rp 50.000')
  await page.goto('/statistik?view=month')
  await expect(main(page)).toContainText('PemasukanRp 0Pengeluaran-Rp 250.000Sisa saldoRp 800.000')
  // What people did to the balance has a line of its own, so that it still adds up: 1.000.000 - 250.000 + 50.000.
  await page.goto('/riwayat')
  await expect(main(page)).toContainText('PemasukanRp 0Pengeluaran-Rp 250.000Utang piutang')
  await expect(main(page)).toContainText('atau dibayarkan orang lain+Rp 50.000')
  await expect(main(page)).toContainText(/Saldo akhir\D*Rp 800\.000/)
  await expect(main(page).getByRole('button', { name: /Riski/ })).toHaveText([/^Buat Riski/, /^Uang dari Riski/, /^Uang ke Riski/])

  await page.goto('/lainnya/utang')
  await expect(main(page)).toContainText('PiutangUtang orang ke kamuRp 0Utang ke orangUtangmu yang belum dibayarRp 50.000')
  await expect(main(page).getByRole('listitem')).toHaveText(['Kamu berutang ke Dina Rp 50.000', 'Tidak ada utang dengan Riski'])
})

test('an old expense becomes a transfer to someone who is added later and counts, unless their debt starts after it', async ({ page }) => {
  await start(page, { transactions: [transaction('kos', 'expense', 500_000, '2026-12-03', { categoryId: 'cat-housing', note: 'Bayar kos dulu ke Riski' })] })
  const riski = await addPerson(page, 'Riski')
  await page.goto('/?edit=kos')
  await page.getByRole('button', { name: /^Jenis transaksi/ }).click()
  await page.getByRole('option', { name: 'Transfer' }).click()
  await pick(page, 'Ke', 'Riski')
  await expect(sheet(page)).not.toContainText('sebelum utang awal')
  await save(page, 'Simpan perubahan')
  await page.goto(riski)
  await expect(debt(page)).toHaveText('Riski berutang ke kamu Rp 500.000')
  await page.goto('/riwayat?periode=2026-12')
  await expect(main(page)).toContainText('PemasukanRp 0PengeluaranRp 0')

  const since = main(page).getByLabel(/^Sejak tanggal/)
  const dina = await addPerson(page, 'Dina', async () => {
    await main(page).getByText('Dina berutang ke kamu').click()
    await main(page).locator('input[inputmode="numeric"]').fill('100000')
    await since.fill('2026-12-20')
  })
  await expect(debt(page)).toHaveText('Dina berutang ke kamu Rp 100.000')
  await page.goto('/?edit=kos')
  await pick(page, 'Ke', 'Dina')
  await expect(sheet(page)).toContainText('Tanggal ini sebelum utang awal dengan Dina (20 Des 2026), jadi utangnya tidak berubah.')
  await save(page, 'Simpan perubahan')
  await page.goto(riski)
  await expect(debt(page)).toHaveText('Tidak ada utang dengan Riski')
  await page.goto(dina)
  await expect(debt(page)).toHaveText('Dina berutang ke kamu Rp 100.000')

  // It is the date that leaves it out, and that can be corrected.
  await page.getByRole('link', { name: 'Ubah orang' }).click()
  await since.fill('2026-12-03')
  await button(page, 'Simpan').click()
  await expect(debt(page)).toHaveText('Dina berutang ke kamu Rp 600.000')
})

test('more than what is owed can be paid, and the form says what comes of it before it is saved', async ({ page }) => {
  await start(page, { wallets: [BCA, person('riski', 'Riski', -100_000)] })
  await page.goto('/lainnya/utang/riski')
  await expect(debt(page)).toHaveText('Kamu berutang ke Riski Rp 100.000')
  const warning = sheet(page).getByText(/Setelah ini/)
  await move(page, 'Bayar utang', 100_000)
  await pick(page, 'Dari', 'BCA')
  await expect(warning).toHaveCount(0)
  await changeAmount(page, 150_000)
  await expect(warning).toHaveText('Lebih Rp 50.000. Setelah ini Riski berutang ke kamu Rp 50.000.')
  await save(page)
  await expect(debt(page)).toHaveText('Riski berutang ke kamu Rp 50.000')

  await move(page, 'Terima pembayaran', 80_000)
  await expect(warning).toHaveText('Lebih Rp 30.000. Setelah ini kamu berutang ke Riski Rp 30.000.')
  await save(page)
  await expect(debt(page)).toHaveText('Kamu berutang ke Riski Rp 30.000')
  // Another loan is no payment, so there is nothing to say about it.
  await move(page, 'Pinjam', 500_000)
  await expect(warning).toHaveCount(0)
})

test('what is stored is only warned about when the change makes it more than was owed, and a copy that does is asked about first', async ({ page }) => {
  await start(page, {
    wallets: [BCA, person('riski', 'Riski'), person('dina', 'Dina', -80_000)],
    transactions: [
      transaction('loan', 'transfer', 300_000, '2026-12-20', { toWalletId: 'riski' }),
      transaction('back', 'transfer', 100_000, '2026-12-28', { walletId: 'riski', toWalletId: 'bca' }),
      transaction('gift', 'income', 80_000, '2026-12-29', { walletId: 'dina', categoryId: 'cat-gift-income', note: 'Dari Dina' }),
    ],
  })
  const warning = sheet(page).getByText(/Setelah ini/)
  // A part of this loan is back already, which doesn't make it a payment.
  await page.goto('/?edit=loan')
  await expect(sheet(page).getByRole('button', { name: /^Ke Riski/ })).toContainText('berutang ke kamu Rp 200.000')
  await expect(warning).toHaveCount(0)
  await changeAmount(page, 80_000)
  await expect(warning).toHaveText('Lebih Rp 20.000. Setelah ini kamu berutang ke Riski Rp 20.000.')
  // Of what was paid back once, as much is still owed.
  await page.goto('/?edit=back')
  await button(page, 'Duplikat').click()
  await expect(page.getByText('Diduplikat ke hari ini')).toBeVisible()
  await page.goto('/lainnya/utang/riski')
  await expect(debt(page)).toHaveText('Riski berutang ke kamu Rp 100.000')

  await page.goto('/?edit=gift')
  await expect(sheet(page).getByRole('button', { name: /^Orang Dina/ })).toContainText('tidak ada utang')
  await expect(warning).toHaveCount(0)
  await changeAmount(page, 100_000)
  await expect(warning).toHaveText('Lebih Rp 20.000. Setelah ini Dina berutang ke kamu Rp 20.000.')
  await changeAmount(page, 80_000)
  await expect(warning).toHaveCount(0)
  await button(page, 'Duplikat').click()
  await expect(warning).toHaveText('Setelah ini Dina berutang ke kamu Rp 80.000.')
  await button(page, 'Tetap duplikat').click()
  await expect(page.getByText('Diduplikat ke hari ini')).toBeVisible()
  await page.goto('/lainnya/utang/dina')
  await expect(debt(page)).toHaveText('Dina berutang ke kamu Rp 80.000')
})

test('another type keeps the own wallet of a transfer, and the same type again keeps the person', async ({ page }) => {
  await start(page, {
    wallets: [BCA, person('riski', 'Riski', 300_000)],
    transactions: [transaction('back', 'transfer', 100_000, '2026-12-28', { walletId: 'riski', toWalletId: 'bca' })],
  })
  const changeType = async (type: string) => {
    await page.getByRole('button', { name: /^Jenis transaksi/ }).click()
    await page.getByRole('option', { name: type }).click()
  }
  // The money came into BCA, whatever it was for. Cash is the wallet that a new one would start with.
  await page.goto('/?edit=back')
  await changeType('Pemasukan')
  await expect(sheet(page).getByRole('button', { name: /^Dompet BCA/ })).toBeVisible()
  // It was only a look: with the type it has, everything is as it was.
  await changeType('Transfer')
  await expect(sheet(page).getByRole('button', { name: /^Dari Riski/ })).toBeVisible()
  await expect(sheet(page).getByRole('button', { name: /^Ke BCA/ })).toBeVisible()

  await page.goto('/lainnya/utang/riski')
  await button(page, 'Pinjam').click()
  await changeType('Transfer')
  await typeAmount(page, 50_000)
  await next(page)
  await expect(sheet(page).getByRole('button', { name: /^Dari Riski/ })).toBeVisible()
  await expect(sheet(page).getByRole('button', { name: /^Ke Cash/ })).toBeVisible()
})

test('a schedule does not pay more than what is owed by itself, and its card says why it waits', async ({ page }) => {
  await start(page, { wallets: [BCA, person('riski', 'Riski', -250_000)] })
  await page.goto('/lainnya/rutin/baru')
  await page.getByPlaceholder('Misal: Kos, Netflix, Cicilan HP').fill('Cicilan Riski')
  const amount = main(page).locator('input[inputmode="numeric"]').first()
  await amount.fill('150000')
  const automatic = page.getByRole('radio', { name: /^Otomatis/ })
  await automatic.check()
  await button(page, 'Transfer').click()
  // Nobody is chosen by themselves, and the hint is about a debt only once someone is.
  await expect(page.getByRole('button', { name: /^Ke dompet/ })).toContainText('BCA')
  await expect(automatic).toHaveAccessibleName('Otomatis Langsung dicatat saat jatuh tempo.')
  await page.getByRole('button', { name: /^Dari dompet/ }).click()
  await page.getByRole('option', { name: 'BCA' }).click()
  await page.getByRole('button', { name: /^Ke dompet/ }).click()
  await page.getByRole('option', { name: 'Riski' }).click()
  await expect(automatic).toHaveAccessibleName(/kecuali kalau lebih dari sisa utangnya/)
  await page.getByLabel(/^Mulai/).fill('2026-12-02')
  await button(page, 'Simpan jadwal').click()

  // The one of December was owed, and of the one of January a part is not.
  const card = main(page).locator('.card').filter({ hasText: 'Jatuh tempo hari ini' })
  await expect(page.getByText('Perlu dikonfirmasi · 1', { exact: true })).toBeVisible()
  const warning = card.getByText('Lebih Rp 50.000. Setelah ini Riski berutang ke kamu Rp 50.000.')
  await expect(warning).toBeVisible()
  await button(page, 'Ubah nominal').click()
  await card.locator('input').fill('100000')
  await expect(warning).toHaveCount(0)
  await button(page, 'Catat').click()
  await expect(page.getByText('Cicilan Riski dicatat')).toBeVisible()
  await page.goto('/lainnya/utang/riski')
  await expect(debt(page)).toHaveText('Tidak ada utang dengan Riski')

  // A month later nothing is owed any more: it waits for that as well.
  await page.clock.setSystemTime(new Date('2027-02-02T12:00:00+07:00'))
  await page.goto('/lainnya/rutin')
  await expect(card).toContainText('Setelah ini Riski berutang ke kamu Rp 150.000.')
  await expect(card).not.toContainText('Lebih')
})

test('a schedule can be an expense that someone else pays, but no income', async ({ page }) => {
  await start(page, { wallets: [BCA, person('dina', 'Dina')] })
  await page.goto('/lainnya/rutin/baru')
  const payer = page.getByRole('button', { name: /^(Dompet|Orang)/ })
  await expect(payer).toContainText('Cash')
  await payer.click()
  await expect(page.getByRole('listbox')).toContainText('BCADibayarkan orang lainDina')
  await page.getByRole('option', { name: 'Dina' }).click()
  await expect(payer).toHaveText(/^Dina/)
  await button(page, 'Pemasukan').click()
  await expect(payer).toContainText('Cash')
  await payer.click()
  await expect(page.getByRole('option')).toHaveText(['Cash', 'BCA'])
})

test('a second person with the same name is only warned about, and someone can be renamed, archived once settled, and deleted when nothing was recorded', async ({ page }) => {
  await start(page, { wallets: [BCA, person('riski', 'Riski')], transactions: [transaction('loan', 'transfer', 50_000, '2026-12-20', { toWalletId: 'riski' })] })
  const other = await addPerson(page, 'riski', () => expect(main(page)).toContainText('Sudah ada orang bernama Riski. Kalau ini orang lain, beri nama yang berbeda supaya tidak tertukar.'))
  await page.getByRole('link', { name: 'Ubah orang' }).click()
  // Nobody has the same name as themselves.
  await page.getByLabel('Nama').fill('Riski Kantor')
  await expect(main(page)).not.toContainText('Sudah ada orang bernama')
  await button(page, 'Simpan').click()
  await expect(page.getByRole('heading', { name: 'Riski Kantor' })).toBeVisible()
  await button(page, 'Hapus orang ini').click()
  await button(page, 'Ketuk lagi untuk menghapus').click()
  await expect(page.getByText('Riski Kantor dihapus')).toBeVisible()
  const rows = main(page).getByRole('listitem')
  await expect(rows).toHaveText(['Riski berutang ke kamu Rp 50.000'])
  await page.goto(other)
  await expect(page.getByText('Orang ini tidak ditemukan.')).toBeVisible()

  await page.goto('/lainnya/utang/riski')
  await expect(button(page, 'Hapus orang ini')).toHaveCount(0)
  await expect(button(page, 'Arsipkan')).toBeDisabled()
  await expect(main(page)).toContainText('Belum lunas. Catat pembayarannya atau ikhlaskan dulu sebelum diarsipkan.')
  await move(page, 'Terima pembayaran', 50_000)
  await save(page)
  await button(page, 'Arsipkan').click()
  await expect(page.getByText('Riski diarsipkan')).toBeVisible()
  await expect(button(page, 'Pinjamkan')).toHaveCount(0)
  // What was owed before belongs to it as well, and that can still be corrected.
  await page.getByRole('link', { name: 'Ubah orang' }).click()
  await expect(main(page)).not.toContainText('sudah diarsipkan')
  await main(page).getByText('Kamu berutang ke Riski').click()
  await main(page).locator('input[inputmode="numeric"]').fill('300000')
  await expect(main(page)).toContainText('Riski sudah diarsipkan. Setelah ini kamu berutang ke Riski Rp 300.000.')
  await page.goto('/lainnya/utang')
  await expect(rows).toHaveCount(0)
  await button(page, 'Diarsipkan (1)').click()
  await expect(rows).toHaveText(['Tidak ada utang dengan Riski'])
  // Nothing new goes there.
  await page.goto('/?add=transfer')
  await typeAmount(page, 1)
  await next(page)
  await expectChoices(page, 'Ke', ['CashRp 50.000', 'BCARp 950.000'])

  // What is deleted there is said, and can be taken back.
  await page.goto('/lainnya/utang/riski')
  await main(page).getByRole('button', { name: /^Uang dari Riski/ }).click()
  await button(page, 'Hapus').click()
  await expect(page.getByText('Transaksi dihapus. Riski sudah diarsipkan. Riski berutang ke kamu Rp 50.000.')).toBeVisible()
  await expect(debt(page)).toContainText('Riski berutang ke kamu Rp 50.000')
  await button(page, 'Urungkan').click()
  await expect(debt(page)).toContainText('Tidak ada utang dengan Riski')
})

test('people can pay for an expense and be on either side of a transfer, after the own wallets and never as the default, but income has none of them', async ({ page }) => {
  await start(page, { wallets: [BCA, person('riski', 'Riski'), person('dina', 'Dina')] })
  const expense = async () => {
    await page.goto('/?add=expense')
    await button(page, 'Makan & Minum').click()
    await typeAmount(page, 50_000)
    await next(page)
  }
  await expense()
  const own = ['CashRp 0', 'BCARp 1.000.000']
  await expectChoices(page, 'Dompet', [...own, 'Dibayarkan orang lain', 'Dinatidak ada utang', 'Riskitidak ada utang'])
  await pick(page, 'Dompet', 'Dina')
  await expect(sheet(page).getByRole('button', { name: /^Orang Dina/ })).toBeVisible()
  // What Dina pays is no money that the user is short of.
  await expect(sheet(page)).not.toContainText(/akan menjadi|Setelah ini/)
  await note(page).fill('Makan siang')
  await save(page)
  await expense()
  await expect(sheet(page).getByRole('button', { name: /^Dompet Cash/ })).toBeVisible()

  await page.goto('/?add=income')
  await button(page, 'Gaji').click()
  await typeAmount(page, 50_000)
  await next(page)
  await expectChoices(page, 'Dompet', own)

  // Riski pays Dina for the user: two people in one transfer.
  await page.goto('/?add=transfer')
  await typeAmount(page, 50_000)
  await next(page)
  await expect(sheet(page).getByRole('button', { name: /^Dari Cash/ })).toBeVisible()
  await expect(sheet(page).getByRole('button', { name: /^Ke BCA/ })).toBeVisible()
  await expectChoices(page, 'Dari', [...own, 'Orang', 'Dinakamu berutang Rp\u00a050.000', 'Riskitidak ada utang'])
  await pick(page, 'Dari', 'Riski')
  await pick(page, 'Ke', 'Dina')
  await save(page)
  await page.goto('/lainnya/utang')
  await expect(main(page).getByRole('listitem')).toHaveText(['Kamu berutang ke Riski Rp 50.000', 'Tidak ada utang dengan Dina'])
  await page.goto('/riwayat')
  await expect(main(page)).toContainText('Uang dari Riski ke Dina')

  // Another kind of entry doesn't keep someone who is none of its choices.
  await main(page).getByRole('button', { name: /^Makan siang/ }).click()
  await page.getByRole('button', { name: /^Jenis transaksi/ }).click()
  await page.getByRole('option', { name: 'Pemasukan' }).click()
  await expect(sheet(page).getByRole('button', { name: /^Dompet (Cash|BCA)/ })).toBeVisible()
})

test('"Ikhlaskan" is for all of what is owed or a part, never for more, and it is income when it was the user who owed it', async ({ page }) => {
  await start(page, { wallets: [BCA, person('riski', 'Riski', 200_000), person('dina', 'Dina', -80_000)] })
  await page.goto('/lainnya/utang/riski')
  await button(page, 'Ikhlaskan').click()
  await expect(sheet(page)).toContainText('Utang Riski yang kamu ikhlaskan dicatat sebagai pengeluaran.')
  await button(page, 'Sosial & Hadiah').click()
  const most = sheet(page).getByText('Paling banyak Rp 200.000, sisa utangnya.')
  await expect(most).toBeVisible()
  await expect(button(page, 'Lanjut')).toBeEnabled()
  await button(page, '0').click()
  await expect(sheet(page)).toContainText('Rp 2.000.000')
  await expect(most).toHaveRole('alert')
  await expect(button(page, 'Lanjut')).toBeDisabled()
  await button(page, 'Reset nominal').click()
  await typeAmount(page, 50_000)
  await next(page)
  // Nothing is saved without a note, and there is no wallet to choose.
  await button(page, 'Simpan').click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(sheet(page).getByRole('button', { name: /^(Dompet|Orang)/ })).toHaveCount(0)
  await note(page).fill('Ongkos pindahan')
  await save(page)
  await expect(debt(page)).toHaveText('Riski berutang ke kamu Rp 150.000')

  await page.goto('/lainnya/utang/dina')
  await button(page, 'Diikhlaskan').click()
  await expect(sheet(page)).toContainText('Utangmu yang diikhlaskan Dina dicatat sebagai pemasukan.')
  await button(page, 'Hadiah').click()
  await next(page)
  await note(page).fill('Dari Dina')
  await save(page)
  await expect(debt(page)).toHaveText('Tidak ada utang dengan Dina')
  await page.goto('/riwayat')
  await expect(main(page)).toContainText('Pemasukan+Rp 80.000Pengeluaran-Rp 50.000')
  await expect(main(page)).toContainText(/Saldo akhir\D*Rp 1\.000\.000/)

  // Nothing is left for it, neither on the page nor behind a link from before.
  await page.goto('/lainnya/utang/dina')
  await expect(button(page, 'Pinjamkan')).toBeVisible()
  await expect(button(page, 'Diikhlaskan')).toHaveCount(0)
  await page.goto('/lainnya/utang/dina?add=expense&let_off=dina')
  await expect(sheet(page)).toContainText('Tidak ada utang dengan Dina yang bisa diikhlaskan.')
})

test('with the eye closed nothing says who owes whom: not on Beranda, in the list, on their page, or in a form', async ({ page }) => {
  await start(page, { wallets: [BCA, person('riski', 'Riski', 300_000), person('dina', 'Dina', -50_000)] })
  await page.goto('/')
  await expect(main(page).getByRole('link', { name: /^Piutang/ })).toHaveText('Piutang Rp 300.000Utang ke orang Rp 50.000')
  await button(page, 'Sembunyikan nominal').click()
  await expect(button(page, 'Tampilkan nominal')).toBeVisible()

  /** Everything on the screen, colours and order too, without the names React makes up. */
  const html = async (part: string) => (await page.locator(part).evaluateAll((all) => all.map((el) => el.outerHTML).join())).replace(/ (id|aria-controls|aria-labelledby|aria-describedby)="[^"]*"/g, '')
  const look = async () => {
    const screens: Record<string, string> = {}
    for (const [path, says] of [
      ['/', 'Utang piutang Rp ••••••'],
      ['/lainnya/utang', 'Dina Rp ••••••Riski Rp ••••••'],
      ['/lainnya/utang/riski', 'Riski Rp ••••••'],
      ['/lainnya/utang/riski/ubah', 'Tampilkan nominal'],
    ]) {
      await page.goto(path)
      await expect(main(page)).toContainText(says)
      // The entrance of a screen is over, and everything it reads is there.
      await page.clock.runFor(1_000)
      screens[path] = await html('main')
    }
    await page.goto('/lainnya/utang/riski?add=transfer&to_wallet=riski')
    await typeAmount(page, 1)
    await next(page)
    await sheet(page).getByRole('button', { name: /^Ke Riski/ }).click()
    await expect(page.getByRole('option', { name: 'Riski' })).toContainText('Rp ••••••')
    screens.form = await html('dialog[open]')
    return screens
  }
  const first = await look()
  for (const [riski, dina] of [[-300_000, 50_000], [300_000, 50_000], [-1, -1]]) {
    await putRows(page, { wallets: [person('riski', 'Riski', riski), person('dina', 'Dina', dina)] })
    const now = await look()
    for (const [screen, seen] of Object.entries(now)) expect(seen, `${screen} with ${riski} and ${dina}`).toBe(first[screen])
  }
  for (const seen of Object.values(first)) expect(seen).not.toMatch(/berutang|[1-9]\d?\d?\.000/)
  expect(first['/']).not.toMatch(/Piutang|Utang ke orang/)

  // When nobody owes anything there is no line on Beranda at all.
  await putRows(page, { wallets: [person('riski', 'Riski'), person('dina', 'Dina')] })
  await page.goto('/')
  await expect(main(page)).toContainText('BCARp ••••••')
  await expect(main(page).getByRole('link', { name: /utang/i })).toHaveCount(0)
})

test('a person is no wallet and a wallet is no person, also not by its address', async ({ page }) => {
  await start(page, { wallets: [BCA, person('riski', 'Riski')] })
  for (const path of ['/lainnya/dompet/riski', '/lainnya/dompet/riski/ubah']) {
    await page.goto(path)
    await expect(page.getByText('Dompet tidak ditemukan.')).toBeVisible()
  }
  for (const path of ['/lainnya/utang/bca', '/lainnya/utang/bca/ubah']) {
    await page.goto(path)
    await expect(page.getByText('Orang ini tidak ditemukan.')).toBeVisible()
  }
  await page.goto('/lainnya/dompet')
  await expect(main(page)).toContainText('BCA')
  await expect(main(page)).not.toContainText('Riski')
})

test('Riwayat finds people by name, Statistik says what they owe, and a file has them too', async ({ page }) => {
  await start(page, {
    wallets: [BCA, person('riski', 'Riski'), person('dina', 'Dina')],
    transactions: [
      transaction('loan', 'transfer', 300_000, '2027-01-01', { toWalletId: 'riski' }),
      transaction('lunch', 'expense', 50_000, '2027-01-02', { walletId: 'dina', categoryId: 'cat-food', note: 'Makan siang' }),
      transaction('coffee', 'expense', 20_000, '2027-01-02', { categoryId: 'cat-food', note: 'Kopi' }),
    ],
  })
  const rows = main(page).getByRole('listitem')
  await page.goto('/riwayat')
  await expect(rows).toHaveCount(3)
  const search = page.getByRole('searchbox')
  await search.fill('risk')
  await expect(rows).toHaveText([/^Uang ke Riski/])
  await search.fill('dina')
  await expect(rows).toHaveText([/^Makan siang/])

  // Of a person there are no balances here, because those would read as money of the user.
  await page.goto('/riwayat?wallet=riski')
  await expect(rows).toHaveText([/^Uang ke Riski/])
  await expect(main(page)).not.toContainText('Saldo')
  await page.goto('/statistik?view=month&wallet=riski')
  await expect(main(page)).toContainText('PiutangRp 300.000')
  await page.goto('/statistik?view=month&wallet=dina')
  await expect(main(page)).toContainText('Pengeluaran-Rp 50.000Utang ke orangRp 50.000')

  await page.goto('/riwayat?wallet=riski')
  await page.getByRole('link', { name: 'Simpan transaksi ini sebagai CSV atau PDF' }).click()
  await expect(page.getByRole('button', { name: /^Dompet/ })).toContainText('Riski')
  await button(page, 'Buat tabel CSV').click()
  expect(await readFile(await download(page, 'Unduh'), 'utf8')).toContain('2027-01-01;10:00;Transfer;;BCA;Riski;300000;')
  await page.getByRole('radio', { name: /PDF/ }).check()
  await button(page, 'Buat laporan PDF').click()
  const pdf = (await readPdf(new Uint8Array(await readFile(await download(page, 'Unduh'))))).flat().join(' ')
  expect(pdf).toContain('Riski berutang ke kamu Rp 300.000')
})

test('people come back from a backup, with what is owed and "Bayar nanti"', async ({ page }) => {
  await start(page, { wallets: [BCA, person('riski', 'Riski')], transactions: [transaction('loan', 'transfer', 300_000, '2027-01-01', { toWalletId: 'riski' })] })
  await addPerson(page, 'Kakak', async () => {
    await main(page).getByText('Kamu berutang ke Kakak').click()
    await main(page).locator('input[inputmode="numeric"]').fill('5000000')
    await page.getByRole('checkbox', { name: /^Bayar nanti/ }).check()
  })
  await expect(debt(page)).toHaveText('Kamu berutang ke Kakak Rp 5.000.000Bayar nanti')
  const file = await backUp(page)
  await deleteAll(page, 'Ya, hapus semuanya')
  await button(page, 'Pulihkan data').click()
  await pickFile(page, file)
  await button(page, 'Ganti data dengan backup').click()
  await expect(page.getByText('Data berhasil dipulihkan')).toBeVisible()
  await page.goto('/lainnya/utang')
  await expect(main(page).getByRole('listitem')).toHaveText(['Riski berutang ke kamu Rp 300.000', 'Kamu berutang ke Kakak Rp 5.000.000Bayar nanti'])
})
