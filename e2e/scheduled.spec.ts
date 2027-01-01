import type { Page } from '@playwright/test'
import { formClosed, onboard, typeAmount } from './helpers.ts'
import { expect, test } from './test.ts'

// Rp 100.000 is spent today, 3 December, and Rp 250.000 is dated tomorrow. Until then that
// one is listed as "Terjadwal" and counts nowhere. Each screen is left open across midnight:
// the four must show the same totals before and after it, without a reload.

async function addExpense(page: Page, amount: number, date?: string) {
  await page.getByRole('button', { name: 'Pengeluaran' }).click()
  await page.getByRole('button', { name: 'Kesehatan', exact: true }).click()
  await typeAmount(page, amount)
  await page.getByRole('button', { name: /Lanjut/ }).click()
  if (date) await page.getByLabel('Tanggal').fill(date)
  await page.getByRole('button', { name: /Simpan/ }).click()
  await formClosed(page)
}

async function setTotalBudget(page: Page, amount: number) {
  await page.getByRole('link', { name: /Atur budget/ }).click()
  await page.getByRole('button', { name: /Atur total anggaran/ }).click()
  await page.getByRole('dialog').locator('input[inputmode="numeric"]').fill(String(amount))
  await page.getByRole('dialog').getByRole('button', { name: 'Simpan' }).click()
  await formClosed(page)
  await page.getByRole('button', { name: 'Kembali' }).click()
}

const SCREENS: { name: string; open: (page: Page) => Promise<void>; before: string[]; after: string[]; listed: boolean }[] = [
  {
    name: 'Beranda',
    open: async () => {},
    before: ['Rp 900.000', 'Hari ini-Rp 100.000', 'Bulan ini-Rp 100.000', 'Rp 100.000 / Rp 2.000.000'],
    after: ['Rp 650.000', 'Hari ini-Rp 250.000', 'Bulan ini-Rp 350.000', 'Rp 350.000 / Rp 2.000.000'],
    listed: true,
  },
  {
    name: 'Riwayat',
    open: (page) => page.getByRole('link', { name: 'Riwayat' }).click(),
    // The card adds up: 0 + 0 − 100.000 + 1.000.000 (the new wallet) = 900.000.
    before: ['Pemasukan+Rp 0Pengeluaran-Rp 100.000Penyesuaian & lainnya', '+Rp 1.000.000Saldo akhirSama dengan Saldo total di BerandaRp 900.000'],
    after: ['Pemasukan+Rp 0Pengeluaran-Rp 350.000Penyesuaian & lainnya', '+Rp 1.000.000Saldo akhirSama dengan Saldo total di BerandaRp 650.000'],
    listed: true,
  },
  {
    name: 'Statistik',
    open: async (page) => {
      await page.getByRole('link', { name: 'Statistik' }).click()
      await page.getByRole('button', { name: 'Bulanan' }).click()
    },
    before: ['Pengeluaran-Rp 100.000', 'Sisa saldoRp 900.000', 'Pengeluaran ÷ 3 hari berjalan'],
    after: ['Pengeluaran-Rp 350.000', 'Sisa saldoRp 650.000', 'Pengeluaran ÷ 4 hari berjalan'],
    listed: false,
  },
  {
    name: 'Budget',
    open: (page) => page.getByRole('link', { name: /Anggaran bulanan/ }).click(),
    before: ['Rp 1.900.000 tersisa', 'Rp 100.000 terpakaidari Rp 2.000.000'],
    after: ['Rp 1.650.000 tersisa', 'Rp 350.000 terpakaidari Rp 2.000.000'],
    listed: false,
  },
]

for (const { name, open, before, after, listed } of SCREENS) {
  test(`${name} counts a future transaction only once its date arrives`, async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-03T23:50:00+07:00') })
    await onboard(page, 1_000_000)
    await setTotalBudget(page, 2_000_000)
    await addExpense(page, 100_000)
    await addExpense(page, 250_000, '2026-12-04')
    await open(page)

    const main = page.getByRole('main')
    for (const text of before) await expect(main).toContainText(text)
    await expect(main.getByText('Terjadwal')).toHaveCount(listed ? 1 : 0)

    await page.clock.runFor('11:00')
    for (const text of after) await expect(main).toContainText(text)
    await expect(main.getByText('Terjadwal')).toHaveCount(0)
  })
}
