import type { Locator, Page } from '@playwright/test'
import { onboard, typeAmount } from './helpers.ts'
import { expect, test } from './test.ts'

// A year that is only half typed (0202) must not get past any form with a date field: the
// entry would be nowhere to be found, and a daily schedule would be recorded 100,000 times.
// Each form says so, stays open, and takes the date once it is right.

const refused = (page: Page) => page.getByRole('alert').filter({ hasText: 'Tahun pada tanggal harus antara 2000 dan 2100.' })
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })

test('a transaction', async ({ page }) => {
  await onboard(page, 1_000_000)
  await page.goto('/?add=expense')
  await button(page, 'Makan & Minum').click()
  await typeAmount(page, 20_000)
  await button(page, /Lanjut/).click()
  await page.getByLabel('Tanggal').fill('0202-12-04')
  await button(page, /Simpan/).click()
  await expect(refused(page)).toBeVisible()
  await page.getByLabel('Tanggal').fill('2026-12-04')
  await button(page, /Simpan/).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('the filter of Riwayat', async ({ page }) => {
  await onboard(page, 1_000_000)
  await page.goto('/riwayat')
  await button(page, /^Filter/).click()
  await page.getByLabel('Dari tanggal').fill('0202-12-04')
  await button(page, 'Terapkan').click()
  await expect(refused(page)).toBeVisible()
  expect(page.url()).not.toContain('from=')
  await page.getByLabel('Dari tanggal').fill('2026-12-04')
  await button(page, 'Terapkan').click()
  await expect(page).toHaveURL(/from=2026-12-04/)
})

test('the CSV export', async ({ page }) => {
  await onboard(page, 1_000_000)
  await page.goto('/?add=expense')
  await button(page, 'Makan & Minum').click()
  await typeAmount(page, 20_000)
  await button(page, /Lanjut/).click()
  await button(page, /Simpan/).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.goto('/lainnya/backup')
  await page.getByRole('radio', { name: /CSV/ }).check()
  await button(page, /^Periode/).click()
  await page.getByRole('option', { name: 'Pilih tanggal' }).click()
  await page.getByLabel('Dari', { exact: true }).fill('0202-12-04')
  await button(page, 'Buat tabel CSV').click()
  await expect(refused(page)).toBeVisible()
  await expect(button(page, 'Unduh')).toHaveCount(0)
  await page.getByLabel('Dari', { exact: true }).fill('2026-01-01')
  await expect(refused(page)).toHaveCount(0)
  await button(page, 'Buat tabel CSV').click()
  await expect(button(page, 'Unduh')).toBeVisible()
})

test('a wallet', async ({ page }) => {
  await onboard(page, 1_000_000)
  await page.goto('/lainnya/dompet/baru')
  await page.getByPlaceholder('Misal: GoPay, BCA').fill('Tabungan')
  await page.getByLabel('Tanggal saldo awal').fill('0202-12-04')
  await button(page, 'Simpan').click()
  await expect(refused(page)).toBeVisible()
  await page.getByLabel('Tanggal saldo awal').fill('2026-12-04')
  await button(page, 'Simpan').click()
  await expect(page.getByRole('heading', { level: 1, name: 'Tabungan' })).toBeVisible()
})

test('a schedule, which also needs whole numbers and the date it ends on', async ({ page }) => {
  await onboard(page, 1_000_000)
  await page.goto('/lainnya/rutin/baru')
  await page.getByPlaceholder('Misal: Kos, Netflix, Cicilan HP').fill('Kos')
  await page.locator('input[inputmode="numeric"]').first().fill('50000')
  await button(page, /^Kategori/).click()
  await page.getByRole('option', { name: 'Tagihan' }).click()

  /** Types this over what is there, saves, and expects a refusal that leaves the field as it was typed. */
  const refuses = async (field: Locator, typed: string, reason: string) => {
    await field.clear()
    await field.pressSequentially(typed)
    await expect(field).toHaveValue(typed)
    await button(page, 'Simpan jadwal').click()
    await expect(page.getByRole('alert')).toHaveText(reason)
    await expect(field).toHaveValue(typed)
  }
  // Not a number field: browsers and languages differ in what they do with a comma there, and 1,5 became 15.
  const every = page.getByLabel('Setiap')
  for (const typed of ['1,5', '1.5', '-2', '0', '', '100']) await refuses(every, typed, 'Isi "Setiap" dengan angka bulat dari 1 sampai 99, tanpa koma atau titik.')
  await every.fill('2')

  await button(page, /^Berakhir/).click()
  await page.getByRole('option', { name: 'Setelah sejumlah kali' }).click()
  const times = page.getByLabel('kali', { exact: true })
  for (const typed of ['1,5', '']) await refuses(times, typed, 'Isi jumlah kalinya dengan angka bulat dari 1 sampai 999, tanpa koma atau titik.')

  await page.getByLabel('Mulai').fill('0202-12-04')
  await button(page, 'Simpan jadwal').click()
  await expect(refused(page)).toBeVisible()
  await page.getByLabel('Mulai').fill('2026-12-01')
  await button(page, /^Berakhir/).click()
  await page.getByRole('option', { name: 'Pada tanggal' }).click()
  // Without a date it was saved as a schedule that never ends.
  await button(page, 'Simpan jadwal').click()
  await expect(page.getByRole('alert')).toHaveText('Isi tanggal berakhirnya, atau pilih "Tidak pernah".')
  await page.getByLabel('Tanggal berakhir').fill('0202-12-04')
  await button(page, 'Simpan jadwal').click()
  await expect(refused(page)).toBeVisible()
  // It would never have recorded anything.
  await page.getByLabel('Tanggal berakhir').fill('2026-11-30')
  await button(page, 'Simpan jadwal').click()
  await expect(page.getByRole('alert')).toHaveText('Tanggal berakhir tidak boleh sebelum tanggal mulai.')
  await page.getByLabel('Tanggal berakhir').fill('2027-12-04')
  await button(page, 'Simpan jadwal').click()
  await expect(page.getByRole('heading', { level: 1, name: 'Transaksi Rutin' })).toBeVisible()
  await expect(page.getByRole('main')).toContainText('Setiap 2 bulan')
})
