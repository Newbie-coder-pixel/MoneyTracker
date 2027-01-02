import type { Page } from '@playwright/test'
import { addWallet, onboard } from './helpers.ts'
import { expect, test } from './test.ts'

// After saving or deleting, the screen a form belongs to must be in the history once, so one
// press of "Kembali" leaves it. With nothing of the app below it, "Kembali" goes to Lainnya.

const back = (page: Page) => page.getByRole('button', { name: 'Kembali' }).click()
const onScreen = (page: Page, title: string) => expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible()

/** Opens a screen from Lainnya, the way a user gets there. */
async function open(page: Page, item: RegExp) {
  await page.getByRole('link', { name: 'Lainnya' }).click()
  await page.getByRole('link', { name: item }).click()
}

async function saveSchedule(page: Page, name: string) {
  await page.getByPlaceholder('Misal: Kos, Netflix, Cicilan HP').fill(name)
  await page.locator('input[inputmode="numeric"]').first().fill('50000')
  await page.getByRole('button', { name: /^Kategori/ }).click()
  await page.getByRole('option', { name: 'Transportasi' }).click()
  await page.getByRole('button', { name: 'Simpan jadwal' }).click()
  await onScreen(page, 'Transaksi Rutin')
}

const scheduleLink = (page: Page) => page.getByRole('link', { name: /^Parkir/ })

test('one "Kembali" is enough after adding, editing or deleting a schedule', async ({ page }) => {
  await onboard(page, 1_000_000)
  await open(page, /Transaksi Rutin/)
  await page.getByRole('link', { name: 'Jadwal' }).click()
  await onScreen(page, 'Jadwal Baru')
  await saveSchedule(page, 'Parkir')
  await back(page)
  await onScreen(page, 'Lainnya')

  await open(page, /Transaksi Rutin/)
  await scheduleLink(page).click()
  await page.getByRole('button', { name: 'Simpan jadwal' }).click()
  await onScreen(page, 'Transaksi Rutin')
  await back(page)
  await onScreen(page, 'Lainnya')

  await open(page, /Transaksi Rutin/)
  await scheduleLink(page).click()
  await page.getByRole('button', { name: 'Hapus jadwal' }).click()
  await page.getByRole('button', { name: 'Ketuk lagi untuk menghapus' }).click()
  await onScreen(page, 'Transaksi Rutin')
  await expect(scheduleLink(page)).toHaveCount(0)
  await back(page)
  await onScreen(page, 'Lainnya')
})

test('also when the form was reloaded before saving', async ({ page }) => {
  await onboard(page, 1_000_000)
  await open(page, /Transaksi Rutin/)
  await page.getByRole('link', { name: 'Jadwal' }).click()
  await onScreen(page, 'Jadwal Baru')
  await page.reload()
  await saveSchedule(page, 'Parkir')
  await expect(scheduleLink(page)).toBeVisible()
  await back(page)
  await onScreen(page, 'Lainnya')
})

for (const reload of [false, true]) {
  test(`a form opened directly${reload ? ' and then reloaded' : ''} makes way for the list, and "Kembali" stays in the app`, async ({ page }) => {
    await onboard(page, 1_000_000)
    // A new tab: there is no list, nor anything else of the app, before the form.
    const tab = await page.context().newPage()
    await tab.goto('/lainnya/rutin/baru')
    if (reload) await tab.reload()
    await saveSchedule(tab, 'Parkir')
    await expect(scheduleLink(tab)).toBeVisible()
    await back(tab)
    await onScreen(tab, 'Lainnya')
  })
}

test('a second tap on save, just before the list is back, does nothing', async ({ page }) => {
  await onboard(page, 1_000_000)
  // The list is the first screen of this tab, so going back twice would leave the app.
  const tab = await page.context().newPage()
  await tab.goto('/lainnya/rutin')
  await tab.getByRole('link', { name: 'Jadwal' }).click()
  await tab.getByRole('button', { name: 'Simpan jadwal' }).evaluate((button: HTMLButtonElement) => {
    // Going back takes a moment. The tap comes once the app has asked for it, but before it happens.
    const go = history.go.bind(history)
    history.go = async (delta) => {
      go(delta)
      for (let i = 0; i < 20; i++) await null
      button.click()
    }
  })
  await saveSchedule(tab, 'Parkir')
  await expect(scheduleLink(tab)).toHaveCount(1)
  await back(tab)
  await onScreen(tab, 'Lainnya')
})

test('a second tap on save, just before the page of a new person is there, does not add them twice', async ({ page }) => {
  await onboard(page, 0)
  await page.goto('/lainnya/utang/baru')
  await page.getByLabel('Nama').fill('Riski')
  const save = page.getByRole('button', { name: 'Simpan' })
  await save.evaluate((button: HTMLButtonElement) => {
    // Their page takes the place of the form, and the tap comes when that is about to be shown.
    const replace = history.replaceState.bind(history)
    history.replaceState = (...to) => {
      replace(...to)
      button.click()
    }
  })
  await save.click()
  await onScreen(page, 'Riski')
  await back(page)
  await open(page, /^Utang piutang/)
  await expect(page.getByRole('main').getByRole('listitem')).toHaveText(['Tidak ada utang dengan Riski'])
})

async function deleteWallet(page: Page) {
  await page.getByRole('button', { name: 'Hapus dompet' }).click()
  await page.getByRole('button', { name: 'Ketuk lagi untuk menghapus' }).click()
}

test('one "Kembali" is enough after adding, editing or deleting a wallet', async ({ page }) => {
  await onboard(page, 1_000_000)
  await open(page, /^Dompet/)
  await page.getByRole('link', { name: 'Tambah' }).click()
  await page.getByPlaceholder('Misal: GoPay, BCA').fill('GoPay')
  await page.getByRole('button', { name: 'Simpan' }).click()
  await onScreen(page, 'GoPay')

  // Editing ends on the wallet's own page, one step above the list.
  await page.getByRole('link', { name: 'Ubah dompet' }).click()
  await page.getByPlaceholder('Misal: GoPay, BCA').fill('GoPay Kantor')
  await page.getByRole('button', { name: 'Simpan' }).click()
  await onScreen(page, 'GoPay Kantor')
  await back(page)
  await onScreen(page, 'Dompet')

  await page.getByRole('link', { name: /^GoPay Kantor/ }).click()
  await deleteWallet(page)
  await onScreen(page, 'Dompet')
  await back(page)
  await onScreen(page, 'Lainnya')
})

test('deleting a wallet that was just added, or opened from Beranda, ends on the list too', async ({ page }) => {
  await onboard(page, 1_000_000)
  await open(page, /^Dompet/)
  await page.getByRole('link', { name: 'Tambah' }).click()
  await page.getByPlaceholder('Misal: GoPay, BCA').fill('GoPay')
  await page.getByRole('button', { name: 'Simpan' }).click()
  await onScreen(page, 'GoPay')
  await deleteWallet(page)
  await onScreen(page, 'Dompet')
  await back(page)
  await onScreen(page, 'Lainnya')

  // From Beranda there is no list below the wallet yet: it comes in its place.
  await addWallet(page, 'BCA', 0)
  await page.goto('/')
  await page.getByRole('link', { name: /^BCA/ }).click()
  await deleteWallet(page)
  await onScreen(page, 'Dompet')
  await back(page)
  await onScreen(page, 'Beranda')
})

test('one "Kembali" is enough after adding, editing or deleting someone in Utang piutang', async ({ page }) => {
  await onboard(page, 1_000_000)
  const save = () => page.getByRole('button', { name: 'Simpan' }).click()
  await open(page, /^Utang piutang/)
  await page.getByRole('link', { name: 'Tambah' }).click()
  await page.getByPlaceholder('Misal: Riski').fill('Riski')
  await save()
  await onScreen(page, 'Riski')
  await page.getByRole('link', { name: 'Ubah orang' }).click()
  await page.getByPlaceholder('Misal: Riski').fill('Riski Kantor')
  await save()
  await onScreen(page, 'Riski Kantor')
  await back(page)
  await onScreen(page, 'Utang piutang')

  await page.getByRole('link', { name: /Riski Kantor/ }).click()
  await page.getByRole('button', { name: 'Hapus orang ini' }).click()
  await page.getByRole('button', { name: 'Ketuk lagi untuk menghapus' }).click()
  await onScreen(page, 'Utang piutang')
  await back(page)
  await onScreen(page, 'Lainnya')
})

test('a wallet form opened directly ends on the wallet, and "Kembali" stays in the app', async ({ page }) => {
  await onboard(page, 1_000_000)
  const bca = await addWallet(page, 'BCA', 0)
  const tab = await page.context().newPage()
  await tab.goto(`${bca}/ubah`)
  await tab.getByRole('button', { name: 'Simpan' }).click()
  await onScreen(tab, 'BCA')
  await back(tab)
  await onScreen(tab, 'Lainnya')
})
