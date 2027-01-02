import type { Page } from '@playwright/test'
import { addWallet, button, formClosed, onboard, record, typeAmount } from './helpers.ts'
import { expect, test } from './test.ts'

test('an expense in a new "Lainnya" category lowers the balance and survives a reload', async ({ page }) => {
  await onboard(page, 500_000)
  await expect(page.getByText('Rp 500.000').first()).toBeVisible()

  await page.getByRole('button', { name: 'Pengeluaran' }).click()
  await page.getByRole('button', { name: 'Lainnya', exact: true }).click()
  await page.getByPlaceholder('Misal: Kopi').fill('Kopi')
  await page.getByRole('radio', { name: 'coffee' }).click()
  await page.getByRole('button', { name: /Lanjut/ }).click()
  await typeAmount(page, 20_000)
  await page.getByRole('button', { name: /Lanjut/ }).click()
  await expect(page.getByText('Kopi')).toBeVisible()
  await page.getByRole('textbox', { name: 'Catatan' }).fill('Latte')
  await page.getByRole('button', { name: /Simpan/ }).click()
  await formClosed(page)

  await expect(page.getByText('Tersimpan')).toBeVisible()
  await expect(page.getByText('Rp 480.000').first()).toBeVisible()
  await expect(page.getByText('-Rp 20.000').first()).toBeVisible()

  // IndexedDB keeps it across a reload (offline-first, no server).
  await page.reload()
  await expect(page.getByText('Rp 480.000').first()).toBeVisible()
  await expect(page.getByText('Kopi')).toBeVisible()
})

test('a typed name that already exists reuses that category', async ({ page }) => {
  await onboard(page, 100_000)
  await page.getByRole('button', { name: 'Pengeluaran' }).click()
  await page.getByRole('button', { name: 'Lainnya', exact: true }).click()
  await page.getByPlaceholder('Misal: Kopi').fill('kesehatan')
  await expect(page.getByText('Kategori "Kesehatan" sudah ada')).toBeVisible()
  await expect(page.getByRole('radiogroup', { name: 'Ikon' })).toHaveCount(0)
  await page.getByPlaceholder('Misal: Kopi').fill('lainnya')
  await expect(page.getByRole('button', { name: /Lanjut/ })).toBeDisabled()
})

test('deleting a transaction can be undone', async ({ page }) => {
  await onboard(page, 100_000)
  await page.getByRole('button', { name: 'Pengeluaran' }).click()
  await record(page, 'Kesehatan', 30_000, 'Obat')
  await expect(page.getByText('Rp 70.000').first()).toBeVisible()

  await page.getByText('Kesehatan').click()
  await page.getByRole('button', { name: /Hapus/ }).click()
  await expect(page.getByText('Transaksi dihapus')).toBeVisible()
  await expect(page.getByText('Rp 100.000').first()).toBeVisible()
  await page.getByRole('button', { name: 'Urungkan' }).click()
  await expect(page.getByText('Rp 70.000').first()).toBeVisible()
})

test('a date before the opening balance warns that the balance will not change', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T10:00:00+07:00') })
  await onboard(page, 500_000)
  await page.getByRole('button', { name: 'Pengeluaran' }).click()
  await page.getByRole('button', { name: 'Kesehatan', exact: true }).click()
  await typeAmount(page, 30_000)
  await page.getByRole('button', { name: /Lanjut/ }).click()
  const warning = page.getByText('Tanggal ini sebelum saldo awal Cash (3 Des 2026), jadi saldo Cash tidak berubah.')
  await expect(page.getByText('Hari ini, 3 Des')).toBeVisible()
  await expect(warning).toHaveCount(0)
  await page.getByLabel('Tanggal').fill('2026-12-02')
  await expect(warning).toBeVisible()

  // And that is what happens: it counts as spending, the balance stays.
  await button(page, 'Obat').click()
  await page.getByRole('button', { name: /Simpan/ }).click()
  await formClosed(page)
  const main = page.getByRole('main')
  await expect(main).toContainText('Bulan ini-Rp 30.000')
  await expect(main).toContainText('CashRp 500.000')
})

async function add(page: Page, kind: 'Pemasukan' | 'Pengeluaran' | 'Transfer', category: string | null, amount: number, note?: string) {
  await page.goto('/')
  await page.getByRole('main').getByRole('button', { name: kind, exact: true }).click()
  if (category) await page.getByRole('button', { name: category, exact: true }).click()
  await typeAmount(page, amount)
  await page.getByRole('button', { name: /Lanjut/ }).click()
  if (note) await button(page, note).click()
  await page.getByRole('dialog').getByRole('button', { name: category ? 'Simpan' : 'Transfer', exact: true }).last().click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

test('an edit warns with the balance it really leaves, and names every wallet that goes below 0', async ({ page }) => {
  await onboard(page, 100_000)
  await addWallet(page, 'BCA', 0)
  await add(page, 'Pemasukan', 'Gaji', 500_000, 'Gaji bulanan')
  await add(page, 'Pengeluaran', 'Kesehatan', 550_000, 'Obat') // Cash is at Rp 50.000 now
  const main = page.getByRole('main')
  const sheet = page.getByRole('dialog')
  const warnings = sheet.getByText(/akan menjadi/)
  await main.getByRole('button', { name: /^Gaji/ }).click()
  await expect(sheet.getByText('Langkah 3 dari 3')).toBeVisible()
  await expect(warnings).toHaveCount(0)

  // A lower income: 50.000 − 500.000 + 100.000.
  await sheet.getByRole('button', { name: /^Nominal/ }).click()
  await page.getByRole('button', { name: 'Reset nominal' }).click()
  await typeAmount(page, 100_000)
  await page.getByRole('button', { name: /Lanjut/ }).click()
  await expect(warnings).toHaveText(['Saldo Cash akan menjadi -Rp 350.000'])

  // An expense instead: the income is gone and the same amount is spent on top.
  await sheet.getByRole('button', { name: /Jenis transaksi/ }).click()
  await page.getByRole('option', { name: 'Pengeluaran' }).click()
  await expect(warnings).toHaveText(['Saldo Cash akan menjadi -Rp 550.000'])

  // Paid from BCA: Cash still loses its income, and BCA has nothing to pay with.
  await sheet.getByRole('button', { name: /^Dompet/ }).click()
  await page.getByRole('option', { name: /BCA/ }).click()
  await expect(warnings).toHaveText(['Saldo Cash akan menjadi -Rp 450.000', 'Saldo BCA akan menjadi -Rp 100.000'])

  // Saving leaves exactly those balances.
  await sheet.getByRole('button', { name: /^Kategori/ }).click()
  await sheet.getByRole('button', { name: 'Kesehatan', exact: true }).click()
  await sheet.getByRole('button', { name: /Simpan/ }).click()
  await expect(sheet).toHaveCount(0)
  await expect(main).toContainText('Cash-Rp 450.000BCA-Rp 100.000')
})

test('swapping the wallets of a transfer warns about the one that gave the money away', async ({ page }) => {
  await onboard(page, 100_000)
  await addWallet(page, 'BCA', 0)
  await add(page, 'Transfer', null, 80_000)
  const main = page.getByRole('main')
  await expect(main).toContainText('CashRp 20.000BCARp 80.000')
  await main.getByRole('listitem').getByRole('button', { name: /Transfer/ }).click()
  await expect(page.getByRole('dialog').getByText(/akan menjadi/)).toHaveCount(0)
  await page.getByRole('button', { name: 'Tukar dompet' }).click()
  // BCA gives back the Rp 80.000 it got and then pays Rp 80.000 itself.
  await expect(page.getByRole('dialog').getByText(/akan menjadi/)).toHaveText(['Saldo BCA akan menjadi -Rp 80.000'])
})
