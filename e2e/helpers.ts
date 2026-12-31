import { expect, type Page } from '@playwright/test'

/**
 * Runs onboarding with one cash wallet holding `cash` Rupiah and lands on Beranda. There is no
 * share menu from here on, whatever the browser: some have one and others don't, and a test can't
 * operate it. A backup therefore ends at "Unduh", unless the test brings a menu of its own.
 */
export async function onboard(page: Page, cash: number) {
  await page.addInitScript(() => ['share', 'canShare'].forEach((name) => Reflect.deleteProperty(Navigator.prototype, name)))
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

export const main = (page: Page) => page.getByRole('main')
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

/** Types an amount on the sheet's keypad. */
export async function typeAmount(page: Page, amount: number) {
  for (const digit of String(amount)) await button(page, digit).click()
}

/** Saves an expense in "Makan & Minum" from the first wallet, dated today unless said otherwise. */
export async function spend(page: Page, amount: number, date?: string) {
  await page.goto('/?add=expense')
  await button(page, 'Makan & Minum').click()
  await typeAmount(page, amount)
  await page.getByRole('button', { name: /Lanjut/ }).click()
  if (date) await page.getByRole('dialog').locator('input[type="date"]').fill(date)
  await page.getByRole('button', { name: /Simpan/ }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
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

/** Makes a backup file on the open backup screen, with this password or without one. */
export async function makeFile(page: Page, password?: string) {
  await page.getByRole('button', { name: /Backup sekarang/ }).click()
  if (password === undefined) return button(page, 'Tanpa password').click()
  await page.getByLabel('Password (minimal 8 karakter)').fill(password)
  await page.getByLabel('Ulangi password').fill(password)
  await button(page, 'Buat file dengan password').click()
}

/** Taps a button that downloads something, and returns where the file went. */
export async function download(page: Page, name: string): Promise<string> {
  const started = page.waitForEvent('download')
  await button(page, name).click()
  return (await started).path()
}

/** Makes a backup and downloads it; returns where the file went. */
export async function backUp(page: Page, password?: string): Promise<string> {
  await page.goto('/lainnya/backup')
  await makeFile(page, password)
  return download(page, 'Unduh')
}

export const pickFile = (page: Page, file: Parameters<ReturnType<Page['locator']>['setInputFiles']>[0]) => page.getByLabel('Pilih file backup').setInputFiles(file)

/** "Hapus semua data"; `versions` is the answer to whether the earlier versions go too. */
export async function deleteAll(page: Page, versions: string) {
  await page.goto('/lainnya/pengaturan')
  await button(page, 'Hapus semua data').click()
  await page.getByRole('radio', { name: versions }).click()
  await page.getByLabel(/untuk konfirmasi/).fill('HAPUS')
  await button(page, 'Hapus semua').click()
  await expect(page.getByRole('button', { name: /Mulai/ })).toBeVisible()
}
