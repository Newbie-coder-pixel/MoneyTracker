import { expect, test, type Page } from '@playwright/test'
import { addWallet, backUp, button, deleteAll, download, main, makeFile, onboard, pickFile, spend } from './helpers.ts'

// A real backup of the version before this one, with the PIN 1234 in it as that version still did.
// On 20 August 2026 it showed Cash Rp 575.000 and BCA Rp 4.897.500. "Kos" (Rp 400.000 from BCA)
// is recorded by itself on the 20th from September on; "WiFi" waits to be confirmed.
const OLD_BACKUP = 'e2e/fixtures/backup-2026-08-20-with-pin.json'

/** One side of the comparison: "Sekarang" or "Setelahnya". */
const side = (page: Page, title: string) => page.getByRole('heading', { name: title, exact: true }).locator('..')

async function typePin(page: Page, pin: string) {
  for (const digit of pin) await button(page, digit).click()
  await button(page, 'OK').click()
}

async function setOpeningBalance(page: Page, wallet: string, amount: number) {
  await page.goto(`/lainnya/dompet/${wallet}/ubah`)
  await page.locator('input[inputmode="numeric"]').first().fill(String(amount))
  await button(page, 'Simpan').click()
  await expect(page.getByRole('heading', { name: 'Cash' })).toBeVisible()
}

/** The databases that hold anything besides the app's own, with their number of rows. */
const copies = (page: Page) =>
  page.evaluate(async () => {
    const found: Record<string, number> = {}
    for (const { name = '' } of await indexedDB.databases()) {
      if (name === 'money-tracker') continue
      const database = await new Promise<IDBDatabase>((resolve) => {
        const open = indexedDB.open(name)
        open.onsuccess = () => resolve(open.result)
      })
      for (const store of database.objectStoreNames) {
        const rows = await new Promise<number>((resolve) => {
          const count = database.transaction(store).objectStore(store).count()
          count.onsuccess = () => resolve(count.result)
        })
        if (rows) found[`${name}/${store}`] = rows
      }
      database.close()
    }
    return found
  })

test('a backup of the version before, with a PIN in it, restores on a new phone and catches up once', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-30T12:00:00+07:00') })
  await page.goto('/')
  await button(page, 'Pulihkan data').click()
  await pickFile(page, OLD_BACKUP)
  // Nothing to lose here yet, so no word has to be typed.
  await expect(side(page, 'Sekarang')).toContainText('0 transaksi')
  await expect(side(page, 'Setelahnya')).toContainText('Rp 3.872.500')
  await expect(page.getByText('Termasuk 4 transaksi rutin yang terlewat')).toBeVisible()
  await expect(main(page)).toContainText('BCARp 3.297.500')
  await button(page, 'Ganti data dengan backup').click()

  // The PIN of the file doesn't lock this phone, and opening the app again adds nothing.
  await expect(main(page)).toContainText('CashRp 575.000BCARp 3.297.500')
  const oldFile = page.getByText('Hapus file backup yang lama')
  await expect(oldFile).toBeVisible()
  await page.reload()
  await expect(main(page)).toContainText('CashRp 575.000BCARp 3.297.500')

  // That the file still has a PIN in it is said until it is closed. The restored file is the last backup.
  await expect(oldFile).toBeVisible()
  await button(page, 'Tutup').click()
  await expect(page.getByText('Backup terakhir 132 hari lalu')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Backup terakhir 132 hari lalu')).toBeVisible()
  await expect(oldFile).toHaveCount(0)
  await page.goto('/lainnya/rutin')
  await expect(page.getByText('Perlu dikonfirmasi · 5')).toBeVisible()
})

test('replacing shows both totals, asks for the word, and keeps the PIN of this phone', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-30T10:00:00+07:00') })
  await onboard(page, 250_000)
  await spend(page, 20_000)
  await page.goto('/lainnya/pengaturan')
  await page.getByRole('button', { name: /Kunci dengan PIN/ }).click()
  await typePin(page, '4321')
  await expect(page.getByText('Ulangi PIN baru')).toBeVisible()
  await typePin(page, '4321')
  await expect(page.getByText('PIN disimpan')).toBeVisible()

  await page.getByRole('link', { name: /Backup/ }).click()
  await pickFile(page, OLD_BACKUP)
  await expect(side(page, 'Sekarang')).toContainText('Rp 230.0001 transaksi1 dompet')
  await expect(side(page, 'Setelahnya')).toContainText('Rp 3.872.5007 transaksi2 dompet')
  const replace = button(page, 'Ganti data dengan backup')
  await expect(replace).toBeDisabled()
  const word = page.getByLabel(/Ketik GANTI/)
  await word.fill('ganti saja')
  await expect(replace).toBeDisabled()
  await word.fill('GANTI')
  await replace.click()

  await expect(page.getByText('Data berhasil dipulihkan')).toBeVisible()
  await expect(main(page)).toContainText('CashRp 575.000BCARp 3.297.500')
  await page.reload()
  await typePin(page, '4321')
  await expect(main(page)).toContainText('CashRp 575.000BCARp 3.297.500')
})

test('merging asks which opening balance is right, shows the outcome, and does nothing the second time', async ({ page }) => {
  await onboard(page, 250_000)
  await spend(page, 10_000)
  const file = await backUp(page)
  await page.goto('/riwayat')
  await main(page).getByRole('button', { name: /Makan & Minum/ }).click()
  await button(page, 'Hapus').click()
  await expect(page.getByText('Transaksi dihapus')).toBeVisible()
  await spend(page, 20_000)
  await setOpeningBalance(page, 'wallet-cash', 300_000)

  await page.goto('/lainnya/backup')
  await pickFile(page, file)
  await page.getByRole('radio', { name: /Gabungkan/ }).click()
  const [mine, theirs] = [page.getByRole('radio', { name: /Dari HP ini/ }), page.getByRole('radio', { name: /Dari backup/ })]
  await expect(page.getByRole('group', { name: 'Cash' })).toContainText(/Rp 300\.000 sejak .*Saldo jadi Rp 270\.000.*Rp 250\.000 sejak .*Saldo jadi Rp 220\.000/)
  // Nothing is chosen or can be saved beforehand.
  await expect(mine).not.toBeChecked()
  await expect(theirs).not.toBeChecked()
  await expect(button(page, 'Gabungkan data')).toHaveCount(0)
  await theirs.click()
  await expect(side(page, 'Setelahnya')).toContainText('Rp 220.0002 transaksi')
  await expect(main(page)).toContainText('CashRp 220.000sekarang Rp 280.000')
  await button(page, 'Gabungkan data').click()
  await expect(page.getByText('Data berhasil dipulihkan')).toBeVisible()
  await page.goto('/lainnya/dompet')
  await expect(main(page)).toContainText('CashRp 220.000')

  await page.goto('/lainnya/backup')
  await pickFile(page, file)
  await page.getByRole('radio', { name: /Gabungkan/ }).click()
  await expect(page.getByText('Semua isi backup ini sudah ada di HP')).toBeVisible()
  await expect(button(page, 'Gabungkan data')).toHaveCount(0)
})

test('a preview left open past midnight keeps the choices but has to be checked again', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-30T23:50:00+07:00') })
  await onboard(page, 250_000)
  await spend(page, 10_000)
  const file = await backUp(page)
  await setOpeningBalance(page, 'wallet-cash', 300_000)
  // Counts from the 31st, so the balance shown changes at midnight.
  await spend(page, 5_000, '2026-12-31')

  await page.goto('/lainnya/backup')
  await pickFile(page, file)
  await page.getByRole('radio', { name: /Gabungkan/ }).click()
  // Keeping this phone's opening balance would leave nothing to merge.
  await page.getByRole('radio', { name: /Dari HP ini/ }).click()
  await expect(page.getByText('jadi tidak ada yang perlu digabungkan')).toBeVisible()
  await page.getByRole('radio', { name: /Dari backup/ }).click()
  await expect(side(page, 'Setelahnya')).toContainText('Rp 240.000')

  await page.clock.runFor('11:00')
  await expect(page.getByText('jadi angkanya dihitung ulang')).toBeVisible()
  await expect(side(page, 'Setelahnya')).toContainText('Rp 235.000')
  await expect(page.getByRole('radio', { name: /Dari backup/ })).toBeChecked()
  await expect(button(page, 'Gabungkan data')).toHaveCount(0)
  await button(page, 'Sudah saya periksa').click()
  await button(page, 'Gabungkan data').click()
  await expect(page.getByText('Data berhasil dipulihkan')).toBeVisible()
  await expect(main(page)).toContainText('Saldo totalRp 235.000')
})

test('"Hapus semua data" can keep the earlier versions, and they restore from the first screen', async ({ page }) => {
  await onboard(page, 250_000)
  await spend(page, 20_000)
  await page.goto('/lainnya/pengaturan')
  await button(page, 'Hapus semua data').click()
  await page.getByLabel(/untuk konfirmasi/).fill('HAPUS')
  // The word alone is not enough: the question has no answer yet.
  await expect(button(page, 'Hapus semua')).toBeDisabled()
  await expect(page.getByText('tanpa PIN')).toHaveCount(0)
  await page.getByRole('radio', { name: 'Tidak, simpan di HP ini' }).click()
  await expect(page.getByText('Siapa pun yang membuka aplikasi ini bisa memulihkan datamu tanpa PIN. Kalau HP mau dijual atau dipinjamkan, sebaiknya hapus juga versi sebelumnya.')).toBeVisible()
  await button(page, 'Hapus semua').click()

  await button(page, 'Pulihkan data').click()
  await expect(page.getByText('hilang kalau data situs atau cache browser dihapus')).toBeVisible()
  await page.getByRole('button', { name: /Sebelum hapus semua data.*1 transaksi • saldo total Rp 230\.000/ }).click()
  await button(page, 'Pulihkan versi ini').click()
  // The preview shows the same balance, so it can't tell that the restore is done.
  await expect(page.getByText('Data berhasil dipulihkan')).toBeVisible()
  await expect(main(page)).toContainText('Saldo totalRp 230.000')

  // The empty app from before that is an earlier version now too, newest first.
  await page.goto('/lainnya/backup')
  await expect(page.getByRole('button', { name: /Sebelum/ })).toHaveText([/Sebelum kembali ke versi lain0 transaksi/, /Sebelum hapus semua data1 transaksi/])
})

test('"Hapus semua data" leaves no copy behind when the earlier versions go too', async ({ page }) => {
  await onboard(page, 250_000)
  await spend(page, 20_000)
  await deleteAll(page, 'Tidak, simpan di HP ini')
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        const open = indexedDB.open('money-tracker-premigration', 1)
        open.onupgradeneeded = () => open.result.createObjectStore('snapshots').put({ data: {} }, 'latest')
        open.onsuccess = () => resolve(open.result.close())
      }),
  )
  expect(await copies(page)).toEqual({ 'money-tracker-premigration/snapshots': 1, 'money-tracker-snapshots/contents': 1, 'money-tracker-snapshots/snapshots': 1 })
  await onboard(page, 100_000)
  await deleteAll(page, 'Ya, hapus semuanya')
  expect(await copies(page)).toEqual({})
  await button(page, 'Pulihkan data').click()
  await expect(page.getByText('Pilih file backup (.json)')).toBeVisible()
  await expect(page.getByText('Pulihkan versi sebelumnya')).toHaveCount(0)
})

test('a broken row stops the backup, says how to correct it, and can be saved as an emergency copy', async ({ page }) => {
  await onboard(page, 250_000)
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        const open = indexedDB.open('money-tracker')
        open.onsuccess = () => {
          const tx = open.result.transaction('transactions', 'readwrite')
          tx.objectStore('transactions').put({ id: 'broken', type: 'expense', amount: 25_000, categoryId: 'cat-food', walletId: 'gone', date: '2026-12-10', time: '10:00', note: 'Kopi susu', createdAt: 1, updatedAt: 1 })
          tx.oncomplete = () => resolve(open.result.close())
        }
      }),
  )
  await page.goto('/lainnya/backup')
  await page.getByRole('button', { name: /Backup sekarang/ }).click()
  const note = page.getByRole('alert').filter({ hasText: 'Backup belum dibuat' })
  await expect(note).toContainText('10 Des 2026 • Rp 25.000 • Kopi susu')
  await expect(note).toContainText('Masalahnya: dompetnya tidak ada')

  // The emergency copy says what it is and doesn't count as a backup.
  const emergency = page.waitForEvent('download')
  await button(page, 'Simpan apa adanya').click()
  expect((await emergency).suggestedFilename()).toMatch(/^money-tracker-DARURAT-mungkin-tidak-bisa-dipulihkan-.*\.json$/)
  await expect(page.getByText('Belum pernah backup.')).toBeVisible()
  await pickFile(page, await (await emergency).path())
  await expect(page.getByText('transaksi baris 1 tidak valid (dompetnya tidak ada)')).toBeVisible()

  await page.getByRole('link', { name: 'Buka dan betulkan' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /^Dompet/ }).click()
  await page.getByRole('option', { name: /Cash/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: /Simpan/ }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await makeFile(page)
  await expect(note).toHaveCount(0)
  await download(page, 'Unduh')
  await button(page, 'Sudah tersimpan').click()
  await expect(page.getByText('Terakhir:')).toBeVisible()
})

for (const width of [320, 360]) {
  test(`everything about backups fits a ${width} px wide phone`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 })
    await onboard(page, 987_654_321)
    await addWallet(page, 'Tabungan Pendidikan Anak', 123_456_789)
    await spend(page, 20_000)
    /** The furthest right that anything on the page reaches. */
    const reach = () => main(page).evaluate((el) => Math.ceil(Math.max(document.documentElement.scrollWidth, ...[...el.querySelectorAll('*')].map((child) => child.getBoundingClientRect().right))))

    await page.goto('/lainnya/backup')
    await page.getByRole('button', { name: /Backup sekarang/ }).click()
    await button(page, 'Buat file dengan password').click()
    await expect(page.getByText('Password minimal 8 karakter.')).toBeVisible()
    expect(await reach()).toBe(width)
    await button(page, 'Tanpa password').click()
    await expect(button(page, 'Unduh')).toBeVisible()
    expect(await reach()).toBe(width)
    // The form was longer, so the page was scrolled down; the note about the file must not end up under the header.
    const [header, name, note] = [page.getByRole('banner'), page.getByText(/^money-tracker-backup-/), page.getByText('siapa pun yang memegangnya')]
    const underHeader = async () => (await name.boundingBox())!.y - (await header.boundingBox())!.height
    await expect.poll(underHeader).toBeGreaterThan(0)
    await expect(note).toBeInViewport({ ratio: 1 })
    const file = await backUp(page, 'kopi susu 77')
    await expect(button(page, 'Unduh lagi')).toBeVisible()
    expect(await reach()).toBe(width)
    await setOpeningBalance(page, 'wallet-cash', 987_654_322)

    await page.goto('/lainnya/backup')
    await pickFile(page, file)
    await expect(button(page, 'Buka file')).toBeVisible()
    expect(await reach()).toBe(width)
    await page.getByLabel('Password file backup').fill('kopi susu 77')
    await button(page, 'Buka file').click()
    await expect(button(page, 'Ganti data dengan backup')).toBeVisible()
    expect(await reach()).toBe(width)
    await page.getByRole('radio', { name: /Gabungkan/ }).click()
    await page.getByRole('radio', { name: /Dari backup/ }).click()
    await button(page, 'Gabungkan data').click()
    await expect(page.getByText('Data berhasil dipulihkan')).toBeVisible()
    await page.goto('/lainnya/backup')
    await page.getByRole('button', { name: /Sebelum gabungkan backup/ }).click()
    await expect(button(page, 'Pulihkan versi ini')).toBeVisible()
    expect(await reach()).toBe(width)
    await page.goto('/lainnya/pengaturan')
    await button(page, 'Hapus semua data').click()
    await page.getByRole('radio', { name: 'Tidak, simpan di HP ini' }).click()
    expect(await reach()).toBe(width)
  })
}
