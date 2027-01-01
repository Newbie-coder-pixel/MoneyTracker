import type { Page } from '@playwright/test'
import { addWallet, onboard, typeAmount } from './helpers.ts'
import { expect, test } from './test.ts'

const archive = (page: Page) => page.getByRole('button', { name: 'Arsipkan' })

/** "Kos", Rp 400.000 from the BCA wallet, due today and waiting for confirmation. */
async function addSchedule(page: Page, more: () => Promise<void> = async () => {}) {
  await page.goto('/lainnya/rutin/baru')
  await page.getByPlaceholder('Misal: Kos, Netflix, Cicilan HP').fill('Kos')
  await page.locator('input[inputmode="numeric"]').first().fill('400000')
  await page.getByRole('button', { name: /^Kategori/ }).click()
  await page.getByRole('option', { name: 'Tagihan' }).click()
  await page.getByRole('button', { name: /^Dompet/ }).click()
  await page.getByRole('option', { name: 'BCA' }).click()
  await more()
  await page.getByRole('button', { name: 'Simpan jadwal' }).click()
  // With the count: the form's own hint also says "Perlu dikonfirmasi", before anything is saved.
  await expect(page.getByText(/Perlu dikonfirmasi · \d/)).toBeVisible()
}

async function pauseSchedule(page: Page) {
  await page.goto('/lainnya/rutin')
  await page.getByRole('checkbox', { name: 'Jeda Kos' }).click()
  await page.getByRole('button', { name: 'Simpan perubahan' }).click()
  await expect(page.getByText('Perubahan disimpan')).toBeVisible()
}

async function archiveWallet(page: Page, address: string) {
  await page.goto(address)
  await archive(page).click()
  await expect(page.getByText('Dompet diarsipkan')).toBeVisible()
}

test('a wallet used by a schedule: archiving is blocked, and an item already waiting asks for another wallet', async ({ page }) => {
  await onboard(page, 1_000_000)
  const bca = await addWallet(page, 'BCA', 0)

  await addSchedule(page)
  await expect(page.getByText('Pilih dompet lain')).toHaveCount(0)

  // The reason names the schedule.
  await page.goto(bca)
  await expect(page.getByText('Masih dipakai jadwal rutin yang aktif: Kos.')).toBeVisible()
  await expect(archive(page)).toBeDisabled()

  // A paused schedule doesn't block it, but its item is still waiting.
  await pauseSchedule(page)
  await archiveWallet(page, bca)

  await page.goto('/lainnya/rutin')
  await expect(page.getByText('Dompet BCA sudah diarsipkan. Pilih dompet lain.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Catat' })).toBeDisabled()
  await page.getByRole('button', { name: /^Dompet/ }).click()
  await expect(page.getByRole('option', { name: 'BCA' })).toHaveCount(0)
  await page.getByRole('option', { name: 'Cash' }).click()
  await page.getByRole('button', { name: 'Catat' }).click()
  await expect(page.getByText('Kos dicatat')).toBeVisible()
  await expect(page.getByText(/Perlu dikonfirmasi/)).toHaveCount(0)

  await page.goto('/')
  await expect(page.getByRole('main')).toContainText('Saldo totalRp 600.000')
})

test('a wallet picked on one waiting item is dropped once the schedule has moved to another', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T10:00:00+07:00') })
  await onboard(page, 1_000_000)
  const bca = await addWallet(page, 'BCA', 0)
  await addWallet(page, 'GoPay', 0)
  // Daily since yesterday: two items are waiting.
  await addSchedule(page, async () => {
    await page.getByRole('button', { name: /^Frekuensi/ }).click()
    await page.getByRole('option', { name: 'Harian' }).click()
    await page.getByLabel('Mulai').fill('2026-12-02')
  })
  await pauseSchedule(page)
  await archiveWallet(page, bca)

  await page.goto('/lainnya/rutin')
  const pick = async (item: number, wallet: string) => {
    await page.getByRole('button', { name: /^Dompet/ }).nth(item).click()
    await page.getByRole('option', { name: wallet }).click()
  }
  await expect(page.getByText('Perlu dikonfirmasi · 2')).toBeVisible()
  await pick(1, 'GoPay')
  await pick(0, 'Cash')
  await page.getByRole('button', { name: 'Catat' }).first().click()
  // The schedule uses Cash now, so the other item says Cash and has nothing left to choose.
  await expect(page.getByText('Perlu dikonfirmasi · 1')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Dompet/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Catat' }).click()
  await expect(page.getByText(/Perlu dikonfirmasi/)).toHaveCount(0)

  // Both are in Cash; yesterday's is from before its opening balance, so only today's counts.
  await page.goto('/')
  await expect(page.getByRole('main')).toContainText('CashRp 600.000')
  await expect(page.getByRole('main')).toContainText('GoPayRp 0')
})

/** BCA with Rp 25.000, all of it spent, then archived. Ends on its page. */
async function archivedBca(page: Page) {
  await onboard(page, 1_000_000)
  const bca = await addWallet(page, 'BCA', 25_000)
  await page.getByRole('button', { name: 'Catat' }).click()
  await page.getByRole('button', { name: 'Kesehatan', exact: true }).click()
  await typeAmount(page, 25_000)
  await page.getByRole('button', { name: /Lanjut/ }).click()
  await page.getByRole('button', { name: /Simpan/ }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await archive(page).click()
  await expect(page.getByText('Dompet diarsipkan')).toBeVisible()
  await page.goto(bca)
}

test('editing an old transaction in an archived wallet warns before it leaves a balance there', async ({ page }) => {
  await archivedBca(page)
  const main = page.getByRole('main')
  const sheet = page.getByRole('dialog')
  const warning = (balance: string) => sheet.getByText(`Dompet BCA sudah diarsipkan, tapi saldonya akan menjadi ${balance}, bukan Rp 0.`)
  await main.getByRole('button', { name: /^Kesehatan/ }).click()

  // As it is, BCA stays at Rp 0; a note changes nothing about that.
  await sheet.getByLabel('Catatan').fill('Obat')
  await expect(sheet.getByText(/sudah diarsipkan/)).toHaveCount(0)

  // A lower amount leaves the difference behind.
  await sheet.getByRole('button', { name: /^Nominal/ }).click()
  await page.getByRole('button', { name: 'Reset nominal' }).click()
  await typeAmount(page, 10_000)
  await page.getByRole('button', { name: /Lanjut/ }).click()
  await expect(warning('Rp 15.000')).toBeVisible()

  // Moved to another wallet, all of it comes back.
  await sheet.getByRole('button', { name: /^Dompet/ }).click()
  await page.getByRole('option', { name: /Cash/ }).click()
  await expect(warning('Rp 25.000')).toBeVisible()

  // It is a warning, not a block, and it tells the truth.
  await sheet.getByRole('button', { name: /Simpan/ }).click()
  await expect(sheet).toHaveCount(0)
  await expect(main).toContainText('Bank · diarsipkanSaldoRp 25.000')
})

test('deleting an old transaction in an archived wallet says what that leaves there', async ({ page }) => {
  await archivedBca(page)
  const main = page.getByRole('main')
  await main.getByRole('button', { name: /^Kesehatan/ }).click()
  await page.getByRole('button', { name: /Hapus/ }).click()
  await expect(page.getByText('Transaksi dihapus. Saldo dompet BCA yang diarsipkan sekarang Rp 25.000.')).toBeVisible()
  await expect(main).toContainText('Bank · diarsipkanSaldoRp 25.000')
  await page.getByRole('button', { name: 'Urungkan' }).click()
  await expect(main).toContainText('Bank · diarsipkanSaldoRp 0')
})

test('Duplikat refuses a transaction of an archived wallet and says why', async ({ page }) => {
  await archivedBca(page)
  const rows = page.getByRole('main').getByRole('button', { name: /^Kesehatan/ })
  await rows.click()
  await page.getByRole('button', { name: 'Duplikat' }).click()
  await expect(page.getByRole('alert')).toHaveText('Dompet BCA sudah diarsipkan, jadi tidak bisa dipakai untuk transaksi baru.')
  await page.getByRole('button', { name: 'Tutup' }).click()
  await expect(rows).toHaveCount(1)
})
