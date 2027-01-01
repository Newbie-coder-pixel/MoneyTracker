import type { Page } from '@playwright/test'
import { formClosed, onboard, typeAmount } from './helpers.ts'
import { expect, test } from './test.ts'

// A fixed "today" so the payday periods are predictable: Tuesday 1 Dec 2026, Jakarta time.
const TODAY = new Date('2026-12-01T10:00:00+07:00')

async function addIncome(page: Page, category: string, amount: number) {
  await page.getByRole('button', { name: 'Pemasukan' }).click()
  await page.getByRole('button', { name: category, exact: true }).click()
  await typeAmount(page, amount)
  await page.getByRole('button', { name: /Lanjut/ }).click()
  await page.getByRole('button', { name: /Simpan/ }).click()
  await formClosed(page)
  await expect(page.getByText('Tersimpan')).toBeVisible()
}

test('a payday on the 30th makes Riwayat show the gajian-to-gajian period with balances', async ({ page }) => {
  await page.clock.setFixedTime(TODAY)
  await page.goto('/')
  await page.getByRole('button', { name: /Mulai/ }).click()

  await expect(page.getByRole('heading', { name: 'Kapan kamu gajian?' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Lanjut ke dompet/ })).toBeDisabled()
  await page.getByRole('radio', { name: /Tanggal tetap/ }).click()
  // Dropdowns open as a bottom sheet of options; the chosen one closes it.
  await page.getByRole('button', { name: /^Tanggal gajian/ }).click()
  await page.getByRole('option', { name: 'Tgl 30' }).click()
  await expect(page.getByRole('button', { name: 'Tanggal gajian: Tgl 30' })).toBeVisible()
  await expect(page.getByText('Desember 2026 (30 Nov – 29 Des)')).toBeVisible()
  await page.getByRole('button', { name: /Lanjut ke dompet/ }).click()

  await page.locator('input[inputmode="numeric"]').first().fill('1000000')
  await page.getByLabel('Tambah E-wallet').uncheck()
  await page.getByLabel('Tambah Rekening bank').uncheck()
  await page.getByRole('button', { name: /Lanjut ke pengingat/ }).click()
  await page.getByRole('button', { name: /Lewati/ }).click()
  await expect(page.getByText('Transaksi terakhir')).toBeVisible()
  // The payday was chosen during onboarding, so no prompt on Beranda.
  await expect(page.getByText('Atur tanggal gajian')).toHaveCount(0)

  await addIncome(page, 'Gaji', 500_000)

  await page.getByRole('link', { name: 'Riwayat' }).click()
  await expect(page.getByRole('main').getByText('Desember 2026', { exact: true })).toBeVisible()
  await expect(page.getByText('30 Nov – 29 Des', { exact: true })).toBeVisible()
  // The wallet was opened inside this period, so its opening balance shows as "lainnya", not as income.
  const card = page.getByRole('region', { name: 'Ringkasan' })
  await expect(card).toContainText('Sisa November 2026Saldo di akhir periode sebelumnyaRp 0')
  await expect(card).toContainText('Pemasukan+Rp 500.000')
  await expect(card).toContainText('Pengeluaran-Rp 0')
  await expect(card).toContainText('+Rp 1.000.000')
  await expect(card).toContainText('Penyesuaian & lainnya')
  await expect(card).toContainText('Saldo akhirSama dengan Saldo total di BerandaRp 1.500.000')
  // Same number as Saldo total on Beranda.
  await page.getByRole('link', { name: 'Beranda' }).click()
  await expect(page.getByText('Rp 1.500.000').first()).toBeVisible()
  await page.getByRole('link', { name: 'Riwayat' }).click()

  await page.getByRole('button', { name: 'Periode sebelumnya' }).click()
  await expect(page.getByRole('main').getByText('November 2026', { exact: true })).toBeVisible()
  await expect(page.getByText('30 Okt – 29 Nov', { exact: true })).toBeVisible()
  await expect(page.getByText(/Tidak ada transaksi di November 2026/)).toBeVisible()
  await page.getByRole('button', { name: 'Cari di semua waktu' }).click()
  await expect(page.getByText('Semua waktu', { exact: true })).toBeVisible()
  await expect(page.getByRole('main').getByText('Gaji', { exact: true })).toBeVisible()
})

test('one period can start early, and the previous one ends the day before', async ({ page }) => {
  await page.clock.setFixedTime(TODAY)
  await onboard(page, 100_000) // calendar months: Desember = 1 – 31 Des
  await page.getByRole('link', { name: 'Riwayat' }).click()
  await expect(page.getByText('1 Des – 31 Des', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Gaji masuk tanggal lain?' }).click()
  await page.getByRole('button', { name: /^Periode mulai/ }).click()
  await page.getByRole('option', { name: /27 Nov/ }).click()
  await page.getByRole('button', { name: 'Simpan' }).click()
  await formClosed(page)
  await expect(page.getByText('27 Nov – 31 Des', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Periode sebelumnya' }).click()
  await expect(page.getByText('1 Nov – 26 Nov', { exact: true })).toBeVisible()
})

test('people onboarded before the payday step get a one-time prompt on Beranda', async ({ page }) => {
  await onboard(page, 100_000)
  // Simulate an older install: the flag the new onboarding sets is missing.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('money-tracker')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const tx = open.result.transaction('settings', 'readwrite')
          tx.objectStore('settings').delete('paydayPromptDone')
          tx.oncomplete = () => {
            open.result.close()
            resolve()
          }
        }
      }),
  )
  await page.reload()
  await expect(page.getByText('Kapan kamu gajian?')).toBeVisible()
  await page.getByRole('button', { name: 'Tutup, pakai bulan kalender' }).click()
  await expect(page.getByText('Kapan kamu gajian?')).toHaveCount(0)
  await page.reload()
  await expect(page.getByText('Transaksi terakhir')).toBeVisible()
  await expect(page.getByText('Kapan kamu gajian?')).toHaveCount(0)
})
