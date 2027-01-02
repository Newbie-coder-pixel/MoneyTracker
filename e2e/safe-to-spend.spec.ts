import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { backUp, button, formClosed, main, onboard, putRows, record, spend, type Data } from './helpers.ts'
import { expect, test } from './test.ts'

// "Aman dibelanjakan" on Beranda (FR-4.5). The rules are in lib/safeToSpend.test.ts; this is what the screen makes of them.

// Paid on the 12th: ten days are left, and 11 January is the last of them.
const NOON = new Date('2027-01-02T12:00:00+07:00')
const createdAt = NOON.getTime()

const wallet = (id: string, name: string, initialBalance: number, over: object = {}) => ({
  id, name, type: 'bank', color: '#2563eb', icon: 'landmark', initialBalance, initialDate: '2026-12-01', includeInTotal: true, archived: false, order: 1, createdAt, ...over,
})
const expense = (id: string, amount: number, date: string, note: string) => ({ id, type: 'expense', amount, categoryId: 'cat-food', walletId: 'wallet-cash', date, time: '10:00', note, createdAt, updatedAt: createdAt })
const RENT = {
  id: 'kos', name: 'Kos', template: { type: 'expense', amount: 900_000, categoryId: 'cat-housing', walletId: 'bank', note: '' }, frequency: 'monthly', interval: 1, dayOfMonth: 5, startDate: '2027-01-05', mode: 'auto', paused: false, createdAt,
}
const PAYDAY = { key: 'monthStartDay', value: 12 }

/** The example of the user: Rp 3.000.000 to spend from, savings beside it, a card, rent, a repair that is planned, and lunch today. */
async function useExample(page: Page, data: Data = {}) {
  await page.clock.install({ time: NOON })
  await onboard(page, 1_035_000)
  await putRows(page, {
    wallets: [wallet('bank', 'BCA', 2_000_000), wallet('savings', 'Tabungan', 5_000_000, { includeInTotal: false }), wallet('card', 'Visa', -400_000, { type: 'credit', statementDay: 20, dueDay: 15 })],
    transactions: [expense('lunch', 35_000, '2027-01-02', 'Makan siang'), expense('repair', 100_000, '2027-01-08', 'Servis motor')],
    recurring: [RENT],
    settings: [PAYDAY, { key: 'amountToKeep', value: 200_000 }],
    ...data,
  })
  await page.goto('/')
}

const card = (page: Page) => page.getByRole('button', { name: /^Aman dibelanjakan hari ini/ })
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Aman dibelanjakan' })
/** Every line of the sheet, its parts with a bar between them. */
const lines = async (page: Page) => (await sheet(page).getByRole('listitem').allInnerTexts()).map((text) => text.replace(/\s*\n\s*/g, ' | '))
/** The amount at the end of a line, before the button that a bill has. */
const amountOf = (line: string) => Number(/(-?)Rp ([\d.]+)(?: \| \D+)?$/.exec(line)!.slice(1, 3).join('').replaceAll('.', ''))
const sumOf = (some: string[]) => some.reduce((sum, line) => sum + amountOf(line), 0)
/** The bills of the next 7 days on Beranda, by name. */
const bill = (page: Page, name: string) => main(page).locator('section').filter({ hasText: /^Tagihan 7 hari ke depan/ }).getByText(name, { exact: true })
/** With the eye closed: everything there is, colours too, without the names React makes up. */
async function look(page: Page) {
  await expect(card(page)).toHaveText('Aman dibelanjakan hari iniRp ••••••Rp •••••• aman sampai 11 Jan')
  const shown = await card(page).evaluate((el) => el.closest('section')!.outerHTML)
  await card(page).click()
  await expect(sheet(page)).toContainText('Rp ••••••')
  return [shown, await sheet(page).innerHTML()].map((html) => html.replace(/ (id|aria-[a-z]+)="[^"]*"/g, ''))
}
/** A phone that is picked up on another day. */
async function setDate(page: Page, day: string) {
  await page.clock.setSystemTime(new Date(`${day}T12:00:00+07:00`))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
}

test('the card says what is left today and what is safe until payday, and the sheet adds it up line by line', async ({ page }) => {
  await useExample(page)
  await expect(card(page)).toHaveText('Aman dibelanjakan hari iniRp 108.500Rp 1.400.000 aman sampai 11 Jan')
  // It is above "Hari ini" and "Bulan ini".
  const top = async (text: string) => (await main(page).getByText(text, { exact: true }).boundingBox())!.y
  expect((await card(page).boundingBox())!.y).toBeLessThan(await top('Hari ini'))

  await card(page).click()
  await expect(sheet(page)).toContainText('sampai 11 Jan')
  const all = await lines(page)
  expect(all).toEqual([
    'Saldo dompet | Cash, BCA | Rp 3.000.000',
    'Utang kartu kredit | Visa | -Rp 400.000',
    'Kos | 5 Jan · Rutin | -Rp 900.000 | Sudah dibayar',
    'Servis motor | 8 Jan · Terjadwal | -Rp 100.000',
    'Disisihkan | -Rp 200.000',
    'Aman sampai 11 Jan | Rp 1.400.000',
    'Jatah hari ini | (Rp 1.400.000 + Rp 35.000) ÷ 10 hari | Rp 143.500',
    'Dibelanjakan hari ini | Tanpa transaksi rutin dan yang terjadwal | -Rp 35.000',
    'Sisa hari ini | Rp 108.500',
  ])
  expect(sumOf(all.slice(0, 5))).toBe(amountOf(all[5]))
  expect(sumOf(all.slice(6, 8))).toBe(amountOf(all[8]))
})

test('what is bought today takes from today, and at midnight the rest is shared out again', async ({ page }) => {
  await useExample(page)
  await spend(page, 10_000)
  await expect(card(page)).toContainText('Rp 98.500Rp 1.390.000 aman')
  await card(page).click()
  await expect(sheet(page)).toContainText('Jatah hari ini(Rp 1.390.000 + Rp 45.000) ÷ 10 hariRp 143.500')
  await button(page, 'Tutup').click()

  await page.clock.runFor('12:10:00')
  await expect(page.getByText('Minggu, 3 Jan 2027')).toBeVisible()
  // 1,390,000 over nine days.
  await expect(card(page)).toContainText('Rp 154.444Rp 1.390.000 aman sampai 11 Jan')

  // The rent is recorded by its schedule on the 5th. It was set aside, so that day is a day like any other.
  await page.clock.runFor('48:00:00')
  await expect(page.getByText('Selasa, 5 Jan 2027')).toBeVisible()
  await expect(main(page)).toContainText('Hari ini-Rp 900.000')
  await expect(card(page)).toContainText('Rp 198.571Rp 1.390.000 aman sampai 11 Jan')
})

/** The same app with this much in the bank, and the lunch as expensive as this. */
const STATES = [
  { bank: 2_000_000, lunch: 35_000, says: 'Rp 108.500Rp 1.400.000 aman sampai 11 Jan', total: ['Aman sampai 11 Jan | Rp 1.400.000'], today: 'Sisa hari ini | Rp 108.500' },
  // All of today's share, and not a rupiah more.
  { bank: 2_000_000, lunch: 143_500, says: 'Rp 0Rp 1.291.500 aman sampai 11 Jan', total: ['Aman sampai 11 Jan | Rp 1.291.500'], today: 'Sisa hari ini | Rp 0' },
  { bank: 2_000_000, lunch: 285_000, says: 'Rp 0Lewat Rp 141.500 dari jatah hari iniRp 1.150.000 aman sampai 11 Jan', total: ['Aman sampai 11 Jan | Rp 1.150.000'], today: 'Lewat dari jatah hari ini | Rp 141.500' },
  { bank: 500_000, lunch: 35_000, says: 'Rp 0Memakai Rp 100.000 dari uang yang disisihkan', total: ['Terpakai dari yang disisihkan | Rp 100.000'], today: 'Lewat dari jatah hari ini | Rp 35.000' },
  // The bills can just be paid, and with a rupiah less they can't. Only that rupiah is missing.
  { bank: 400_000, lunch: 35_000, says: 'Rp 0Memakai Rp 200.000 dari uang yang disisihkan', total: ['Terpakai dari yang disisihkan | Rp 200.000'], today: 'Lewat dari jatah hari ini | Rp 35.000' },
  { bank: 399_999, lunch: 35_000, says: 'Rp 0Kurang Rp 1 sampai 11 JanUang yang disisihkan terpakai semuaBelum ada pemasukan di periode ini', total: ['Terpakai dari yang disisihkan | Rp 200.000', 'Kurang sampai 11 Jan | Rp 1'], today: 'Lewat dari jatah hari ini | Rp 35.000' },
]
const put = async (page: Page, { bank, lunch }: (typeof STATES)[number]) => {
  await putRows(page, { wallets: [wallet('bank', 'BCA', bank)], transactions: [expense('lunch', lunch, '2027-01-02', 'Makan siang')] })
  await page.goto('/')
}

test('it says by how much today is over, or how much is missing, and never shows less than nothing as safe', async ({ page }) => {
  await useExample(page)
  for (const state of STATES) {
    await put(page, state)
    await expect(card(page)).toHaveText(`Aman dibelanjakan hari ini${state.says}`)
    await card(page).click()
    await expect(sheet(page).getByRole('listitem')).toHaveCount(8 + state.total.length)
    const all = await lines(page)
    expect([...all.slice(5, -3), all.at(-1)]).toEqual([...state.total, state.today])
    // What is missing is below 0 in the sum, and only called something else.
    const sum = sumOf(all.slice(0, 5))
    expect(Math.abs(sum)).toBe(sumOf(all.slice(5, -3)))
    expect(sum < 0).toBe(!state.total[0].startsWith('Aman'))
  }

  // Once money came in, nobody has to be told that it didn't.
  await putRows(page, { transactions: [{ ...expense('salary', 1_000, '2027-01-02', 'Gaji'), type: 'income', categoryId: 'cat-salary' }] })
  await page.goto('/')
  await expect(card(page)).toContainText('Memakai Rp 199.001 dari uang yang disisihkan')
  await putRows(page, { wallets: [wallet('bank', 'BCA', 300_000)], settings: [{ key: 'amountToKeep', value: 0 }] })
  await page.goto('/')
  // And when nothing was set aside, there is nothing to say about that.
  await expect(card(page)).toHaveText('Aman dibelanjakan hari iniRp 0Kurang Rp 99.000 sampai 11 Jan')
  await card(page).click()
  expect((await lines(page)).slice(4, 6)).toEqual(['Disisihkan | Rp 0', 'Kurang sampai 11 Jan | Rp 99.000'])
})

test('with the eye closed the card and the sheet are the same, however much or little there is', async ({ page }) => {
  await useExample(page)
  await button(page, 'Sembunyikan nominal').click()
  await expect(button(page, 'Tampilkan nominal')).toBeVisible()
  const looks: string[][] = []
  for (const state of STATES) {
    await put(page, state)
    looks.push(await look(page))
  }
  for (const [i, seen] of looks.entries()) expect(seen, STATES[i].says).toEqual(looks[0])
  expect(looks[0].join()).not.toMatch(/Kurang|Lewat|Terpakai|Memakai|expense|warning/)
})

/** Someone in "Utang piutang". Below 0 is what the user owes them. */
const person = (id: string, name: string, before: number, over: object = {}) => wallet(id, name, before, { type: 'person', includeInTotal: false, ...over })
/** Rp 300.000 to Riski, planned for the 9th. */
const REPAYMENT = { ...expense('repayment', 300_000, '2027-01-09', ''), type: 'transfer', categoryId: undefined, toWalletId: 'riski' }

test('what is owed to someone is taken off once, with a line of its own, and not at all with "Bayar nanti"', async ({ page }) => {
  await useExample(page)
  const people = { riski: person('riski', 'Riski', -250_000), dina: person('dina', 'Dina', 900_000), kakak: person('kakak', 'Kakak', -5_000_000, { payLater: true }) }
  await putRows(page, { wallets: Object.values(people), transactions: [REPAYMENT] })
  await page.goto('/')
  // Without people it is 1.400.000. Of the payment 50.000 is more than what is owed, and what Dina owes the user counts for nothing.
  await expect(card(page)).toContainText('Rp 1.100.000 aman sampai 11 Jan')
  await card(page).click()
  const all = await lines(page)
  expect(all.slice(0, 8)).toEqual([
    'Saldo dompet | Cash, BCA | Rp 3.000.000',
    'Utang kartu kredit | Visa | -Rp 400.000',
    'Utang ke Riski | -Rp 250.000',
    'Kos | 5 Jan · Rutin | -Rp 900.000 | Sudah dibayar',
    'Servis motor | 8 Jan · Terjadwal | -Rp 100.000',
    'Uang ke Riski | 9 Jan · Terjadwal. Dari Rp 300.000, sisanya sudah terhitung di utang piutang | -Rp 50.000',
    'Disisihkan | -Rp 200.000',
    'Aman sampai 11 Jan | Rp 1.100.000',
  ])
  expect(sumOf(all.slice(0, 7))).toBe(amountOf(all[7]))

  // With "Bayar nanti" only the payment that is planned counts, and that one in full.
  await putRows(page, { wallets: [{ ...people.riski, payLater: true }] })
  await page.goto('/')
  await expect(card(page)).toContainText('Rp 1.100.000 aman sampai 11 Jan')
  await putRows(page, { transactions: [{ ...REPAYMENT, date: '2027-01-12' }] })
  await page.goto('/')
  await expect(card(page)).toContainText('Rp 1.400.000 aman sampai 11 Jan')
})

test('what someone else pays today counts only for what it takes from the money that is safe', async ({ page }) => {
  await useExample(page)
  await putRows(page, { wallets: [person('dina', 'Dina', 30_000)], transactions: [{ ...expense('coffee', 50_000, '2027-01-02', 'Kopi'), walletId: 'dina' }] })
  await page.goto('/')
  // Dina owed 30.000 of it, so the user owes 20.000 more than before.
  await expect(card(page)).toContainText('Rp 88.500Rp 1.380.000 aman sampai 11 Jan')
  await expect(main(page)).toContainText('Hari ini-Rp 85.000')
  await card(page).click()
  await expect(sheet(page)).toContainText('Utang ke Dina-Rp 20.000')
  await expect(sheet(page)).toContainText('Dibelanjakan hari iniTanpa transaksi rutin dan yang terjadwal. Pengeluaran lewat orang lain hanya dihitung kalau mengurangi uang yang aman.-Rp 55.000')
})

test('with the eye closed the card and the sheet do not say who owes whom', async ({ page }) => {
  await useExample(page)
  await putRows(page, { transactions: [REPAYMENT, { ...expense('coffee', 50_000, '2027-01-02', 'Kopi'), walletId: 'dina' }] })
  await button(page, 'Sembunyikan nominal').click()
  await expect(button(page, 'Tampilkan nominal')).toBeVisible()
  const states = [
    [person('riski', 'Riski', -250_000), person('dina', 'Dina', 0)],
    [person('riski', 'Riski', 250_000), person('dina', 'Dina', 900_000)],
    [person('riski', 'Riski', -9_000_000, { payLater: true }), person('dina', 'Dina', 50_000)],
    [person('riski', 'Riski', -300_000), person('dina', 'Dina', -9_000_000)],
  ]
  const looks: string[][] = []
  for (const wallets of states) {
    await putRows(page, { wallets })
    await page.goto('/')
    looks.push(await look(page))
  }
  for (const [i, seen] of looks.entries()) expect(seen, `state ${i + 1}`).toEqual(looks[0])
  expect(looks[0].join()).toContain('Utang piutang')
  expect(looks[0].join()).not.toMatch(/Riski|Dina|Kurang|Lewat|Terpakai|Memakai/)
})

test('"Sisihkan" is set in the sheet, takes effect at once, and is part of the backup', async ({ page }) => {
  await useExample(page, { settings: [PAYDAY] })
  await expect(card(page)).toContainText('Rp 1.600.000 aman sampai 11 Jan')
  await card(page).click()
  await expect(sheet(page)).toContainText('DisisihkanRp 0')
  const field = sheet(page).getByLabel('Sisihkan')
  const save = button(page, 'Simpan')
  // Nothing to save yet, and nothing that is no amount.
  await expect(save).toBeDisabled()
  await field.fill('200.000,50')
  await field.blur()
  await expect(sheet(page).getByRole('alert')).toContainText('angka bulat')
  await expect(save).toBeDisabled()
  await field.fill('200000')
  await save.click()
  await formClosed(page)
  await expect(page.getByText('Perubahan disimpan')).toBeVisible()
  await expect(card(page)).toContainText('Rp 108.500Rp 1.400.000 aman sampai 11 Jan')

  await page.reload()
  await card(page).click()
  await expect(field).toHaveValue('200.000')
  const file = JSON.parse(await readFile(await backUp(page), 'utf8')) as { data: Data }
  expect(file.data.settings).toContainEqual({ key: 'amountToKeep', value: 200_000 })

  // And back to nothing.
  await page.goto('/')
  await card(page).click()
  await field.fill('')
  await save.click()
  await formClosed(page)
  await expect(card(page)).toContainText('Rp 1.600.000 aman sampai 11 Jan')
})

test('without a schedule for an expense a hint leads to the form for one, and is gone once there is one', async ({ page }) => {
  await useExample(page, { recurring: [{ ...RENT, id: 'salary', name: 'Gaji', template: { ...RENT.template, type: 'income', categoryId: 'cat-salary' } }, { ...RENT, id: 'old', name: 'Kos lama', paused: true }] })
  const hint = main(page).getByRole('link', { name: /^Sewa dan langganan belum dikurangkan/ })
  await expect(hint).toBeVisible()
  await expect(card(page)).toContainText('Rp 2.300.000 aman sampai 11 Jan')
  // It says nothing about how much there is.
  await button(page, 'Sembunyikan nominal').click()
  await expect(hint).toBeVisible()
  await button(page, 'Tampilkan nominal').click()

  await hint.click()
  await page.getByPlaceholder('Misal: Kos, Netflix, Cicilan HP').fill('Kos baru')
  await page.locator('input[inputmode="numeric"]').first().fill('800000')
  await page.getByRole('button', { name: /^Kategori/ }).click()
  await page.getByRole('option', { name: 'Tagihan' }).click()
  await button(page, 'Simpan jadwal').click()
  await expect(page.getByRole('heading', { name: 'Transaksi Rutin' })).toBeVisible()
  await button(page, 'Kembali').click()
  await expect(card(page)).toContainText('Rp 1.500.000 aman sampai 11 Jan')
  await expect(hint).toHaveCount(0)
  // It is due today and asks first, so it isn't recorded yet.
  await card(page).click()
  await expect(sheet(page)).toContainText('Kos baru2 Jan · Menunggu konfirmasi-Rp 800.000')
  // That is where it can be recorded or skipped, so the sheet has no other way to do it.
  await expect(sheet(page).getByRole('button', { name: /^Sudah dibayar/ })).toHaveCount(0)
  await sheet(page).getByRole('link', { name: 'Konfirmasi: Kos baru, 2 Jan' }).click()
  await expect(main(page).getByRole('button', { name: 'Catat' })).toBeVisible()
  await button(page, 'Kembali').click()
  await expect(card(page)).toBeVisible()
  await formClosed(page)
})

test('a long list ends in one line with the sum of the rest, so that it still adds up', async ({ page }) => {
  // Seven bills on each of the nine days to come.
  const daily = Array.from({ length: 7 }, (_, i) => ({ ...RENT, id: `daily${i}`, name: `Parkir ${i + 1}`, frequency: 'daily', startDate: '2027-01-03', template: { ...RENT.template, amount: 1_000 + i } }))
  await useExample(page, { recurring: daily })
  await card(page).click()
  await expect(sheet(page).getByRole('listitem')).toHaveCount(2 + 50 + 1 + 1 + 1 + 3)
  const all = await lines(page)
  // 63 of them, and the repair.
  expect(all[52]).toMatch(/^14 lainnya \| -Rp /)
  expect(sumOf(all.slice(0, 54))).toBe(amountOf(all[54]))
})

/** "Sudah dibayar" in the sheet, which closes then. */
async function markPaid(page: Page, which: string) {
  await card(page).click()
  await button(page, `Sudah dibayar: ${which}`).click()
  await formClosed(page)
  await expect(page.getByText('Jadwal tanggal ini dilewati. Pastikan pembayarannya sudah dicatat.')).toBeVisible()
}

test('a bill that was paid early is taken out everywhere with "Sudah dibayar", and its schedule records nothing until the next one', async ({ page }) => {
  // The rent is due tomorrow, so the bell speaks of it as well.
  await useExample(page, { recurring: [{ ...RENT, dayOfMonth: 3, startDate: '2027-01-03' }] })
  const isThere = async (there: boolean) => {
    await expect(card(page)).toContainText(there ? 'Rp 1.400.000 aman sampai 11 Jan' : 'Rp 2.300.000 aman sampai 11 Jan')
    await expect(bill(page, 'Kos')).toHaveCount(there ? 1 : 0)
    await expect(page.getByRole('link', { name: there ? 'Pengingat, 2 baru' : 'Pengingat, 1 baru' })).toBeVisible()
  }
  await isThere(true)
  await markPaid(page, 'Kos, 3 Jan')
  await isThere(false)
  // It is no payment: that is up to the user.
  await expect(main(page)).toContainText('Hari ini-Rp 35.000')
  await button(page, 'Urungkan').click()
  await isThere(true)
  await markPaid(page, 'Kos, 3 Jan')
  await isThere(false)

  await setDate(page, '2027-01-03')
  await expect(page.getByText('Minggu, 3 Jan 2027')).toBeVisible()
  await expect(card(page)).toContainText('Rp 255.555Rp 2.300.000 aman sampai 11 Jan')
  await expect(main(page)).toContainText('Hari iniRp 00 transaksi')
  await setDate(page, '2027-02-03')
  await expect(page.getByText('Rabu, 3 Feb 2027')).toBeVisible()
  await expect(main(page)).toContainText('Hari ini-Rp 900.0001 transaksi')
})

test('the rent that was paid by hand today and marked as paid does not count as bought today', async ({ page }) => {
  await useExample(page)
  await page.goto('/?add=expense')
  await record(page, 'Tempat Tinggal', 900_000, 'Kos Januari')
  // So far it is an expense like any other, and the rent of the schedule is still to come.
  await expect(card(page)).toContainText('Rp 0Lewat Rp 791.500 dari jatah hari iniRp 500.000 aman sampai 11 Jan')
  await markPaid(page, 'Kos, 5 Jan')
  // As if the schedule had paid it.
  await expect(card(page)).toHaveText('Aman dibelanjakan hari iniRp 108.500Rp 1.400.000 aman sampai 11 Jan')
  await expect(main(page)).toContainText('Hari ini-Rp 935.000')
  await card(page).click()
  await expect(sheet(page)).toContainText('Dibelanjakan hari iniTanpa transaksi rutin, yang terjadwal, dan Rp 900.000 untuk tagihan yang sudah dibayar-Rp 35.000')
})

test('Transaksi Rutin shows the next date and the one that was paid, and "Batalkan" brings the bill back', async ({ page }) => {
  await useExample(page)
  await markPaid(page, 'Kos, 5 Jan')
  const rent = main(page).getByRole('listitem').filter({ hasText: 'Kos' })
  const paid = rent.getByText('5 Jan sudah dibayar')
  await page.goto('/lainnya/rutin')
  await expect(rent).toContainText('34 hari lagi (5 Feb)')
  await expect(paid).toBeVisible()
  // A schedule that is off records nothing anyway, and one that has another day now has nothing to bring back.
  await rent.getByRole('checkbox').uncheck()
  await expect(paid).toHaveCount(0)
  await rent.getByRole('checkbox').check()
  await expect(paid).toBeVisible()
  await putRows(page, { recurring: [{ ...RENT, dayOfMonth: 7 }] })
  await page.reload()
  await expect(rent).toContainText('5 hari lagi (7 Jan)')
  await expect(paid).toHaveCount(0)
  await putRows(page, { recurring: [RENT] })
  await page.reload()

  const undo = button(page, 'Batalkan: Kos, 5 Jan')
  expect((await undo.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await undo.click()
  await expect(page.getByText('Kos 5 Jan dijadwalkan lagi')).toBeVisible()
  await expect(rent).toContainText('3 hari lagi (5 Jan)')
  await expect(paid).toHaveCount(0)
  await page.goto('/')
  await expect(card(page)).toContainText('Rp 108.500Rp 1.400.000 aman sampai 11 Jan')
  await expect(bill(page, 'Kos')).toBeVisible()
  await setDate(page, '2027-01-05')
  await expect(main(page)).toContainText('Hari ini-Rp 900.000')
})

test('a bill of today that its schedule has not recorded can be marked as paid as well, which is not the same as "Lewati"', async ({ page }) => {
  // The rent got this day after the daily run, and a change only counts for the days after that.
  const today = { ...RENT, dayOfMonth: 2, startDate: '2026-12-02', lastProcessedDate: '2027-01-02' }
  const gym = { ...today, id: 'gym', name: 'Gym', mode: 'confirm', lastProcessedDate: '2027-01-01', template: { ...RENT.template, amount: 100_000 } }
  await useExample(page, { recurring: [today, gym] })
  await expect(card(page)).toContainText('Rp 1.300.000 aman sampai 11 Jan')
  await markPaid(page, 'Kos, 2 Jan')
  await expect(card(page)).toContainText('Rp 2.200.000 aman sampai 11 Jan')

  await page.goto('/lainnya/rutin')
  await button(page, 'Lewati').click()
  const schedule = (name: string) => main(page).getByRole('listitem').filter({ hasText: name })
  for (const name of ['Kos', 'Gym']) await expect(schedule(name)).toContainText('31 hari lagi (2 Feb)')
  await expect(schedule('Kos')).toContainText('2 Jan sudah dibayar')
  await expect(schedule('Gym')).not.toContainText('sudah dibayar')
  // Its date is today, so the schedule records it there and then.
  await button(page, 'Batalkan: Kos, 2 Jan').click()
  await expect(schedule('Kos')).not.toContainText('sudah dibayar')
  await page.goto('/')
  await expect(main(page)).toContainText('Hari ini-Rp 935.0002 transaksi')
  await expect(card(page)).toContainText('Rp 108.500Rp 1.400.000 aman sampai 11 Jan')
})

test('salary that comes before payday can start the next period on its date, and each one is asked about once', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-24T12:00:00+07:00') })
  await onboard(page, 500_000)
  await putRows(page, { settings: [{ key: 'monthStartDay', value: 31 }] })
  const question = (date: string) => main(page).getByText(`Gaji sudah masuk? Mulai periode baru dari ${date}`)
  const earn = async (note: string) => {
    await page.goto('/?add=income')
    await record(page, 'Gaji', 6_000_000, note)
  }
  await earn('Gaji Desember')
  await expect(question('24 Des')).toBeVisible()
  await expect(card(page)).toContainText('Rp 928.571Rp 6.500.000 aman sampai 30 Des')

  await button(page, 'Mulai periode baru').click()
  await expect(page.getByText('Januari 2027 mulai 24 Des')).toBeVisible()
  await expect(card(page)).toContainText('Rp 171.052Rp 6.500.000 aman sampai 30 Jan')
  await expect(question('24 Des')).toHaveCount(0)
  await button(page, 'Urungkan').click()
  await expect(card(page)).toContainText('Rp 928.571Rp 6.500.000 aman sampai 30 Des')

  // With the eye closed it is asked as well. No is an answer too, and it stays one.
  await button(page, 'Sembunyikan nominal').click()
  await expect(question('24 Des')).toBeVisible()
  await button(page, 'Tutup').click()
  await expect(question('24 Des')).toHaveCount(0)
  await page.reload()
  await expect(card(page)).toBeVisible()
  await expect(question('24 Des')).toHaveCount(0)

  await setDate(page, '2026-12-28')
  await earn('Gaji Desember, bagian kedua')
  await expect(question('28 Des')).toBeVisible()
  await button(page, 'Mulai periode baru').click()
  await expect(card(page)).toContainText('aman sampai 30 Jan')
  await page.reload()
  await expect(card(page)).toContainText('aman sampai 30 Jan')
  await expect(main(page).getByText(/^Gaji sudah masuk/)).toHaveCount(0)
})
