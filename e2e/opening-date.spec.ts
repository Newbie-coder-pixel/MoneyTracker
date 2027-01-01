import type { Page } from '@playwright/test'
import { onboard } from './helpers.ts'
import { expect, test } from './test.ts'

// A wallet's balance counts from today, whatever its opening date, so that date can't be later.

const date = (page: Page) => page.getByLabel('Tanggal saldo awal')
const save = (page: Page) => page.getByRole('button', { name: 'Simpan' }).click()
const refused = (page: Page) => page.getByText('Tanggal saldo awal tidak boleh setelah hari ini.')
const formWarning = (page: Page) => page.getByText('Tanggal ini belum tiba, padahal saldonya langsung dihitung. Pilih hari ini atau sebelumnya.')

test('a wallet cannot be opened in the future, and the limit moves on at midnight', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T23:50:00+07:00') })
  await onboard(page, 1_000_000)
  await page.goto('/lainnya/dompet/baru')
  await page.getByPlaceholder('Misal: GoPay, BCA').fill('Tabungan')
  await page.locator('input[inputmode="numeric"]').first().fill('700000')
  await expect(date(page)).toHaveAttribute('max', '2026-12-03')
  await expect(formWarning(page)).toHaveCount(0)

  await date(page).fill('2026-12-04')
  await expect(formWarning(page)).toBeVisible()
  await save(page)
  await expect(refused(page)).toBeVisible()

  // Midnight passes with the form still open: 4 December is today now.
  await page.clock.runFor('11:00')
  await expect(date(page)).toHaveAttribute('max', '2026-12-04')
  await expect(formWarning(page)).toHaveCount(0)
  await save(page)
  await expect(page.getByRole('heading', { level: 1, name: 'Tabungan' })).toBeVisible()
  await expect(page.getByRole('main')).toContainText('SaldoRp 700.000')
})

test('an old backup with a wallet opened in the future restores unchanged, with a warning until the date is corrected', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T10:00:00+07:00') })
  await onboard(page, 250_000)
  await page.goto('/lainnya/backup')
  const wallet = { type: 'bank', color: '#2563eb', icon: 'landmark', includeInTotal: true, archived: false, createdAt: 0 }
  const backup = {
    app: 'money-tracker',
    schemaVersion: 1,
    exportedAt: '2026-12-01T03:00:00.000Z',
    data: {
      wallets: [
        { ...wallet, id: 'bca', name: 'BCA', initialBalance: 100_000, initialDate: '2026-12-01', order: 0 },
        { ...wallet, id: 'tabungan', name: 'Tabungan', initialBalance: 700_000, initialDate: '2026-12-10', order: 1 },
      ],
      categories: [],
      transactions: [],
      budgets: [],
      recurring: [],
      recurringOccurrences: [],
      reminders: [],
      settings: [],
    },
  }
  await page.getByLabel('Pilih file backup').setInputFiles({ name: 'lama.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
  await page.getByRole('button', { name: 'Ganti data dengan backup' }).click()
  await expect(page.getByText('Data berhasil dipulihkan')).toBeVisible()
  await expect(page.getByRole('main')).toContainText('Saldo totalRp 800.000')

  // The list marks that wallet only.
  await page.getByRole('link', { name: '2 akun aktif' }).click()
  await expect(page.getByRole('link', { name: /^Tabungan/ })).toContainText('Tanggal saldo awal belum tiba')
  await expect(page.getByRole('link', { name: /^BCA/ })).not.toContainText('belum tiba')

  // Its page explains it.
  await page.getByRole('link', { name: /^Tabungan/ }).click()
  const pageWarning = page.getByText('Tanggal saldo awal dompet ini (10 Des 2026) belum tiba, padahal saldonya sudah dihitung hari ini. Perbaiki tanggalnya lewat Ubah dompet.')
  await expect(pageWarning).toBeVisible()

  // The form shows the stored date as it is, and won't save until it is corrected.
  await page.getByRole('link', { name: 'Ubah dompet' }).click()
  await expect(date(page)).toHaveValue('2026-12-10')
  await expect(formWarning(page)).toBeVisible()
  await save(page)
  await expect(refused(page)).toBeVisible()
  await date(page).fill('2026-12-03')
  await expect(formWarning(page)).toHaveCount(0)
  await save(page)
  await expect(page.getByRole('heading', { level: 1, name: 'Tabungan' })).toBeVisible()
  await expect(pageWarning).toHaveCount(0)
})

test('the warning goes by itself when the opening date arrives', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T10:00:00+07:00') })
  await onboard(page, 250_000)
  // Only an older version could store such a date, so it goes straight into the database.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('money-tracker')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const tx = open.result.transaction('wallets', 'readwrite')
          const wallets = tx.objectStore('wallets')
          const all = wallets.getAll()
          all.onsuccess = () => wallets.put({ ...all.result[0], initialDate: '2026-12-04' })
          tx.oncomplete = () => {
            open.result.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      }),
  )
  await page.goto('/lainnya/dompet')
  const mark = page.getByText('Tanggal saldo awal belum tiba')
  await expect(mark).toBeVisible()
  await page.clock.setSystemTime(new Date('2026-12-04T07:00:00+07:00'))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(mark).toHaveCount(0)
})
