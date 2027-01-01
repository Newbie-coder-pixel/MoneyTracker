import type { Page } from '@playwright/test'
import { onboard, typeAmount } from './helpers.ts'
import { expect, test } from './test.ts'

/** Moves the clock on and lets the open app notice, as when a phone is picked up again. */
async function openAgainOn(page: Page, day: string) {
  await page.clock.setSystemTime(new Date(`${day}T09:00:00+07:00`))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
}

test('an overdue card bill stays in sight, is carried over to the next statement, and goes when it is paid', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-10T09:00:00+07:00') })
  await onboard(page, 5_000_000)

  // Printed on the 25th, due on the 15th. The Rp 1.000.000 owed on 20 November came after
  // the last due date (15 November), so it is on the statement of 25 November.
  await page.goto('/lainnya/dompet/baru')
  await page.getByRole('button', { name: 'Kartu kredit', exact: true }).click()
  await page.getByPlaceholder('Misal: GoPay, BCA').fill('BCA Card')
  await page.locator('input[inputmode="numeric"]').first().fill('1000000')
  await page.getByLabel('Tanggal saldo awal').fill('2026-11-20')
  await page.getByRole('button', { name: 'Simpan' }).click()
  await expect(page.getByText('Belum lunas')).toBeVisible()
  const card = page.url()

  await page.goto('/')
  const billsAhead = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Tagihan 7 hari ke depan' }) })
  const bills = billsAhead.getByRole('listitem')
  await expect(bills).toHaveText(['BCA Card15 DesRp 1.000.000Kartu kredit'])

  // After the due date it no longer drops out of the list.
  await openAgainOn(page, '2026-12-20')
  await expect(bills).toHaveText(['BCA CardLewat jatuh tempo · 15 DesRp 1.000.000Kartu kredit'])
  await page.getByRole('link', { name: /Pengingat/ }).click()
  await expect(page.getByText('Tagihan BCA Card lewat jatuh tempo (15 Des)')).toBeVisible()
  await page.goto(card)
  await expect(page.getByText('Lewat jatuh tempo', { exact: true })).toBeVisible()

  // A purchase before the next statement, which then holds both parts.
  await page.getByRole('button', { name: 'Catat' }).click()
  await page.getByRole('button', { name: 'Kesehatan', exact: true }).click()
  await typeAmount(page, 200_000)
  await page.getByRole('button', { name: /Lanjut/ }).click()
  await page.getByRole('button', { name: /Simpan/ }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await openAgainOn(page, '2026-12-26')
  const main = page.getByRole('main')
  await expect(main).toContainText('Tagihan periode terakhirRp 1.200.000')
  await expect(main).toContainText('Sisa tagihan laluLewat jatuh tempo · 15 DesRp 1.000.000')
  await expect(main).toContainText('Tagihan baruRp 200.000')

  // Part of it: the oldest debt goes down first.
  const pay = async (amount: number) => {
    await page.getByRole('button', { name: 'Bayar tagihan' }).click()
    await typeAmount(page, amount)
    await page.getByRole('button', { name: /Lanjut/ }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Transfer', exact: true }).last().click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  await pay(400_000)
  await expect(main).toContainText('Tagihan periode terakhirRp 800.000')
  await expect(main).toContainText('DesRp 600.000Tagihan baruRp 200.000')

  await pay(800_000)
  await expect(main).toContainText('Tagihan periode terakhirRp 0Lunas')
  await page.goto('/')
  await expect(page.getByText('Transaksi terakhir')).toBeVisible()
  await expect(billsAhead).toHaveCount(0)
})
