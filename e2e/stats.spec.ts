import { expect, test } from '@playwright/test'
import { onboard, typeAmount } from './helpers.ts'

test('Statistik explains how Selisih becomes the wallet balance', async ({ page }) => {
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
  await expect(page.getByText('Pengeluaran ÷ 3 hari berjalan')).toBeVisible()

  const bridge = page.locator('section', { has: page.getByRole('heading', { name: 'Selisih ≠ sisa saldo' }) })
  await expect(bridge).toContainText('Sisa November 2026')
  await expect(bridge).toContainText('Selisih Desember 2026+Rp 500.000')
  // The wallet was opened this period, so its starting money shows as "lainnya".
  await expect(bridge).toContainText('Penyesuaian & lainnya')
  await expect(bridge).toContainText('Sama dengan Saldo total di BerandaRp 1.500.000')

  await bridge.getByRole('link', { name: /Lihat rinciannya di Riwayat/ }).click()
  await expect(page.getByRole('region', { name: 'Ringkasan' })).toContainText('Rp 1.500.000')
})
