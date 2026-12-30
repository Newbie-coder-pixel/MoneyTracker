import { expect, type Page } from '@playwright/test'

/** Runs onboarding with one cash wallet holding `cash` Rupiah and lands on Beranda. */
export async function onboard(page: Page, cash: number) {
  await page.goto('/')
  await page.getByRole('button', { name: /Mulai/ }).click()
  // Calendar months keep the other specs independent of today's date.
  await page.getByRole('radio', { name: /Tidak tentu/ }).click()
  await page.getByRole('button', { name: /Lanjut ke dompet/ }).click()
  await page.locator('input[inputmode="numeric"]').first().fill(String(cash))
  await page.getByLabel('Tambah E-wallet').uncheck()
  await page.getByLabel('Tambah Rekening bank').uncheck()
  await page.getByRole('button', { name: /Lanjut ke pengingat/ }).click()
  await page.getByRole('button', { name: /Lewati/ }).click()
  await expect(page.getByText('Transaksi terakhir')).toBeVisible()
}

/** Types an amount on the sheet's keypad. */
export async function typeAmount(page: Page, amount: number) {
  for (const digit of String(amount)) await page.getByRole('button', { name: digit, exact: true }).click()
}

/** Adds a bank wallet and ends on its page; returns that page's address. */
export async function addWallet(page: Page, name: string, balance: number): Promise<string> {
  await page.goto('/lainnya/dompet/baru')
  await page.getByRole('button', { name: 'Bank', exact: true }).click()
  await page.getByPlaceholder('Misal: GoPay, BCA').fill(name)
  await page.locator('input[inputmode="numeric"]').first().fill(String(balance))
  await page.getByRole('button', { name: 'Simpan' }).click()
  await expect(page.getByRole('heading', { name })).toBeVisible()
  return page.url()
}
