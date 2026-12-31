import { expect, test } from '@playwright/test'
import { onboard } from './helpers.ts'

test('settings wait for "Simpan perubahan", can be discarded, and leaving asks first', async ({ page }) => {
  await onboard(page, 25000)
  await page.getByRole('link', { name: 'Lainnya' }).click()
  await page.getByRole('link', { name: /Pengaturan/ }).click()
  const save = page.getByRole('button', { name: 'Simpan perubahan' })
  await expect(page.getByRole('heading', { name: 'Pengaturan' })).toBeVisible()
  await expect(save).toHaveCount(0)

  // The bar appears for a real change only: switching back leaves nothing to save.
  await page.getByRole('radio', { name: /Tanggal tetap/ }).click()
  await expect(save).toBeVisible()
  await page.getByRole('radio', { name: /Tidak tentu/ }).click()
  await expect(save).toHaveCount(0)

  // "Batalkan" puts the stored values back.
  await page.getByRole('radio', { name: /Tanggal tetap/ }).click()
  await page.getByRole('button', { name: 'Batalkan' }).click()
  await expect(save).toHaveCount(0)
  await expect(page.getByRole('radio', { name: /Tidak tentu/ })).toHaveAttribute('aria-checked', 'true')

  // Leaving with unsaved changes asks; "Tetap di sini" keeps the draft.
  await page.getByRole('checkbox', { name: /Sembunyikan nominal/ }).check()
  await page.getByRole('button', { name: 'Kembali' }).click()
  await expect(page.getByText('Simpan perubahan dulu?')).toBeVisible()
  await page.getByRole('button', { name: 'Tetap di sini' }).click()
  await expect(page.getByRole('heading', { name: 'Pengaturan' })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /Sembunyikan nominal/ })).toBeChecked()

  // "Simpan & keluar" stores it and goes on.
  await page.getByRole('button', { name: 'Kembali' }).click()
  await page.getByRole('button', { name: 'Simpan & keluar' }).click()
  await expect(page.getByRole('heading', { name: 'Lainnya' })).toBeVisible()
  await page.getByRole('link', { name: 'Beranda' }).click()
  await expect(page.getByText('Rp ••••••').first()).toBeVisible()
})

test('a saved payday survives a reload', async ({ page }) => {
  await onboard(page, 25000)
  await page.goto('/lainnya/pengaturan')
  await page.getByRole('radio', { name: /Tanggal tetap/ }).click()
  await page.getByRole('button', { name: 'Simpan perubahan' }).click()
  await expect(page.getByText('Perubahan disimpan')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Simpan perubahan' })).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('radio', { name: /Tanggal tetap/ })).toHaveAttribute('aria-checked', 'true')
})
