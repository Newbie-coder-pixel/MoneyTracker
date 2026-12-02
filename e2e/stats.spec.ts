import { expect, test } from '@playwright/test'
import { onboard, typeAmount } from './helpers.ts'

test('Statistik Bulanan shows the real wallet balance instead of a selisih', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-03T10:00:00+07:00'))
  await onboard(page, 1_000_000)

  await page.getByRole('button', { name: 'Pemasukan' }).click()
  await page.getByRole('button', { name: 'Gaji', exact: true }).click()
  await typeAmount(page, 500_000)
  await page.getByRole('button', { name: /Lanjut/ }).click()
  await page.getByRole('button', { name: /Simpan/ }).click()
  await expect(page.getByText('Tersimpan')).toBeVisible()

  await page.getByRole('link', { name: 'Statistik' }).click()
  await page.getByRole('button', { name: 'Bulanan' }).click()
  const main = page.getByRole('main')
  // Same number as Saldo total on Beranda: starting cash + salary.
  await expect(main).toContainText('Sisa saldoRp 1.500.000Saldo dompet sekarang')
  await expect(main).toContainText('Pengeluaran ÷ 3 hari berjalan')
  await expect(main.getByText('Selisih')).toHaveCount(0)
})
