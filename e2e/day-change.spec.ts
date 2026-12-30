import { expect, test, type Page } from '@playwright/test'
import { onboard, typeAmount } from './helpers.ts'

// `clock.install` keeps the clock running (unlike `setFixedTime`), so the app's own
// timers cross midnight the way they do on a phone that was left open. Nothing here
// reloads the page: a reload would wipe this mark.
const markPage = (page: Page) => page.evaluate(() => void Object.assign(window, { stillOpen: true }))
const stillOpen = (page: Page) => page.evaluate(() => 'stillOpen' in window)

/** Recorded transactions on Beranda; the schedule's upcoming bills have the same name but aren't buttons. */
const recorded = (page: Page, name: string) => page.getByRole('main').getByRole('button', { name: new RegExp(`^${name}`) })

/** An "Otomatis" schedule of Rp 50.000 a day from the cash wallet, starting on `start`. */
async function addDailySchedule(page: Page, name: string, start: string) {
  await page.getByRole('link', { name: 'Lainnya' }).click()
  await page.getByRole('link', { name: /Transaksi Rutin/ }).click()
  await page.getByRole('link', { name: 'Jadwal' }).click()
  await page.getByPlaceholder('Misal: Kos, Netflix, Cicilan HP').fill(name)
  await page.locator('input[inputmode="numeric"]').first().fill('50000')
  await page.getByRole('button', { name: /^Kategori/ }).click()
  await page.getByRole('option', { name: 'Transportasi' }).click()
  await page.getByRole('button', { name: /^Frekuensi/ }).click()
  await page.getByRole('option', { name: 'Harian' }).click()
  await page.getByLabel('Mulai').fill(start)
  await page.getByRole('radio', { name: /Otomatis/ }).click()
  await page.getByRole('button', { name: 'Simpan jadwal' }).click()
  await expect(page.getByText('Jadwal disimpan')).toBeVisible()
  // The list is in the history twice (before and after the form), so two steps back to the tabs.
  await page.getByRole('button', { name: 'Kembali' }).click()
  await page.getByRole('button', { name: 'Kembali' }).click()
  await page.getByRole('link', { name: 'Beranda' }).click()
}

test('an app left open moves to the new day at midnight, without a reload', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T23:50:00+07:00') })
  await onboard(page, 1_000_000)
  await addDailySchedule(page, 'Parkir', '2026-12-04')
  await markPage(page)

  const main = page.getByRole('main')
  await expect(page.getByText('Kamis, 3 Des 2026')).toBeVisible()
  await expect(main).toContainText('Hari ini-Rp 0')
  await expect(page.getByText('Rp 1.000.000').first()).toBeVisible()

  await page.clock.runFor('11:00')

  // The date, today's spending and the balance all moved on, and the schedule was recorded.
  await expect(page.getByText('Jumat, 4 Des 2026')).toBeVisible()
  await expect(recorded(page, 'Parkir')).toHaveCount(1)
  await expect(main).toContainText('Hari ini-Rp 50.000')
  await expect(page.getByText('Rp 950.000').first()).toBeVisible()

  // A second midnight adds one more, never a double.
  await page.clock.runFor('24:00:00')
  await expect(page.getByText('Sabtu, 5 Des 2026')).toBeVisible()
  await expect(recorded(page, 'Parkir')).toHaveCount(2)
  await expect(page.getByText('Rp 900.000').first()).toBeVisible()
  expect(await stillOpen(page)).toBe(true)
})

test('an app that comes back to the foreground on another day catches up at once', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T21:00:00+07:00') })
  await onboard(page, 1_000_000)
  await addDailySchedule(page, 'Parkir', '2026-12-04')
  await markPage(page)

  // Two nights in a pocket: the clock moved on but no timer ran.
  await page.clock.setSystemTime(new Date('2026-12-05T07:00:00+07:00'))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))

  await expect(page.getByText('Sabtu, 5 Des 2026')).toBeVisible()
  await expect(recorded(page, 'Parkir')).toHaveCount(2)
  await expect(page.getByText('Rp 900.000').first()).toBeVisible()
  expect(await stillOpen(page)).toBe(true)
})

test('midnight does not touch a transaction being filled in, but an empty one gets the new date', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T23:50:00+07:00') })
  await onboard(page, 1_000_000)

  // Started before midnight: it stays an expense of 3 December.
  await page.getByRole('button', { name: 'Pengeluaran' }).click()
  await page.getByRole('button', { name: 'Kesehatan', exact: true }).click()
  await typeAmount(page, 25_000)
  await page.clock.runFor('11:00')
  await expect(page.getByText('Langkah 2 dari 3')).toBeVisible()
  await expect(page.getByRole('dialog').getByText('Rp 25.000')).toBeVisible()
  await page.getByRole('button', { name: /Lanjut/ }).click()
  await expect(page.getByText('Kemarin', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /Simpan/ }).click()
  await expect(page.getByText('Tersimpan')).toBeVisible()

  // Opened but still empty at the next midnight: it is an expense of the new day.
  await page.getByRole('button', { name: 'Pengeluaran' }).click()
  await expect(page.getByText('Pilih kategori')).toBeVisible()
  await page.clock.runFor('24:00:00')
  await page.getByRole('button', { name: 'Kesehatan', exact: true }).click()
  await typeAmount(page, 10_000)
  await page.getByRole('button', { name: /Lanjut/ }).click()
  await expect(page.getByText('Hari ini, 5 Des')).toBeVisible()
})

test('a budget being filled in stays with its month when a new one starts', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-31T23:50:00+07:00') })
  await onboard(page, 1_000_000)
  await page.getByRole('link', { name: /Atur budget/ }).click()
  await page.getByRole('button', { name: /Atur total anggaran/ }).click()
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByText(/Desember 2026/)).toBeVisible()
  await sheet.locator('input[inputmode="numeric"]').fill('2000000')

  await page.clock.runFor('11:00')
  // The screen behind it has moved to January, the form has not.
  await expect(page.getByRole('main').getByText(/Januari 2027/)).toBeVisible()
  await expect(sheet.getByText(/Desember 2026/)).toBeVisible()
  await sheet.getByRole('button', { name: 'Simpan' }).click()
  await expect(page.getByText('Budget disimpan')).toBeVisible()
  await expect(page.getByText('Belum ada budget')).toBeVisible()
  await page.getByRole('button', { name: 'Bulan sebelumnya' }).click()
  await expect(page.getByRole('main')).toContainText('dari Rp 2.000.000')
})
