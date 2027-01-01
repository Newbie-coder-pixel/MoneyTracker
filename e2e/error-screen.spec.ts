import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { allData, button, download, leaveFor, main, onboard, pickFile, putRows, setPin, spend, typePin } from './helpers.ts'
import { expect, test } from './test.ts'

// What there is instead of an empty page when a screen or the start of the app fails (PRD §5.3).

const reload = (page: Page) => button(page, 'Muat ulang')
const saveBackup = (page: Page) => button(page, 'Simpan backup')
const openAnyway = (page: Page) => button(page, 'Buka aplikasi')
const enterPin = (page: Page) => page.getByRole('heading', { name: 'Masukkan PIN' })

/** A name that is no text: no version stores that, and no screen can show it. */
const NO_NAME = { id: 'bad', name: { a: 1 }, type: 'bank', color: '#2563eb', icon: 'landmark', initialBalance: 0, initialDate: '2026-01-01', includeInTotal: true, archived: false, order: 9, createdAt: 1 }
/** No time to remind at: that fails every time the app starts, but no screen of the tabs needs it. */
const NO_TIME = { key: 'dailyReminderTime', value: 5 }
/** The code of a screen can't be loaded, as after a new release on a phone without a connection. */
async function withoutCode(page: Page, screen: string) {
  await page.route(`**/${screen}-*.js`, (route) => route.abort())
  await page.goto('/')
}

const exported = async (path: string) => JSON.parse(await readFile(path, 'utf8'))

test('a screen that fails leaves the others, and its backup restores', async ({ page }) => {
  await onboard(page, 250_000)
  await spend(page, 20_000)
  await withoutCode(page, 'StatsPage')
  await page.getByRole('link', { name: 'Statistik' }).click()
  await expect(page.getByRole('heading', { name: 'Layar ini tidak bisa dibuka' })).toBeVisible()
  await expect(openAnyway(page)).toHaveCount(0)
  await saveBackup(page).click()
  await expect(page.getByText('File ini tanpa password: siapa pun yang memegangnya bisa membaca semua transaksimu.')).toBeVisible()
  const file = await download(page, 'Unduh')
  expect((await exported(file)).data.transactions).toHaveLength(1)
  await button(page, 'Sudah tersimpan').click()
  await expect(page.getByText('Backup dicatat')).toBeVisible()

  // The bar at the bottom is still there.
  await page.getByRole('link', { name: 'Beranda' }).click()
  await expect(main(page)).toContainText('Rp 230.000')
  await page.getByRole('link', { name: 'Statistik' }).click()
  await expect(reload(page)).toBeVisible()
  await page.unroute('**/StatsPage-*.js')
  await reload(page).click()
  await expect(main(page)).toContainText('Rp 20.000')
  await page.getByRole('link', { name: 'Lainnya' }).click()
  await page.getByRole('link', { name: /Backup & Ekspor/ }).click()
  await expect(page.getByText('Terakhir:')).toBeVisible()
  await pickFile(page, file)
  await expect(button(page, 'Ganti data dengan backup')).toBeVisible()
})

test('a backup can be made when Beranda cannot open, and says what is wrong with it', async ({ page }) => {
  await onboard(page, 250_000)
  await spend(page, 20_000)
  await putRows(page, { wallets: [NO_NAME] })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Layar ini tidak bisa dibuka' })).toBeVisible()
  await saveBackup(page).click()
  await expect(page.getByText('Ada data yang bermasalah')).toBeVisible()
  const file = await download(page, 'Unduh')
  const { unchecked, data } = await exported(file)
  expect([unchecked, data.transactions.length, data.wallets.length]).toEqual([true, 1, 2])
  // It is no backup to rely on, so there is nothing to confirm.
  await expect(button(page, 'Sudah tersimpan')).toHaveCount(0)
  await page.getByRole('link', { name: 'Riwayat' }).click()
  await expect(main(page)).toContainText('Makan & Minum')
})

test('a screen below Lainnya that fails has a way back', async ({ page }) => {
  await onboard(page, 250_000)
  await withoutCode(page, 'BudgetPage')
  await page.getByRole('link', { name: 'Lainnya' }).click()
  await page.getByRole('link', { name: /Budget/ }).click()
  await expect(page.getByRole('heading', { name: 'Layar ini tidak bisa dibuka' })).toBeVisible()
  await button(page, 'Kembali').click()
  await expect(page.getByRole('heading', { name: 'Lainnya' })).toBeVisible()
})

test('a schedule that is deleted is gone, also when what another one missed cannot be recorded', async ({ page }) => {
  const schedule = (id: string, name: string) => ({
    id, name, template: { type: 'expense', amount: 10_000, categoryId: 'cat-housing', walletId: 'wallet-cash', note: '' }, frequency: 'monthly', interval: 1, dayOfMonth: 1, startDate: '2026-01-01', mode: 'confirm', paused: false, createdAt: 1,
  })
  await onboard(page, 250_000)
  await putRows(page, { recurring: [schedule('kos', 'Kos')] })
  await page.goto('/lainnya/rutin')
  await page.getByRole('link', { name: /Ubah Kos|Kos/ }).first().click()
  await expect(page.getByRole('heading', { name: 'Ubah Jadwal' })).toBeVisible()
  await putRows(page, { recurring: [schedule('netflix', 'Netflix')] })
  // The phone is full from here on.
  await page.evaluate(() => {
    const { add } = IDBObjectStore.prototype
    IDBObjectStore.prototype.add = function (...args) {
      if (this.name === 'recurringOccurrences') throw new DOMException('Ended by the test', 'QuotaExceededError')
      return add.apply(this, args)
    }
  })
  await button(page, 'Hapus jadwal').click()
  await button(page, 'Ketuk lagi untuk menghapus').click()
  await expect(page.getByText('Jadwal dihapus')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Transaksi Rutin' })).toBeVisible()
  expect((await allData(page)).recurring.map((row) => (row as { id: string }).id)).toEqual(['netflix'])
})

test('after a start that failed the app can be opened all the same', async ({ page }) => {
  await onboard(page, 250_000)
  await putRows(page, { settings: [NO_TIME] })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Aplikasi tidak bisa dibuka seperti biasa' })).toBeVisible()
  await expect(page.locator('body')).not.toContainText('Rp')
  await openAnyway(page).click()
  await expect(main(page)).toContainText('Rp 250.000')
})

test('with a PIN, opening the app anyway and the backup both ask for it, every time, with the same delay', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-30T12:00:00+07:00') })
  await onboard(page, 250_000)
  await setPin(page, '1234')
  await putRows(page, { settings: [NO_TIME] })
  await page.goto('/')
  await saveBackup(page).click()
  await expect(enterPin(page)).toBeVisible()
  for (let i = 0; i < 5; i++) {
    await typePin(page, '9999')
    await expect(page.getByText('PIN salah', { exact: true })).toBeVisible()
  }
  await expect(page.getByRole('timer')).toHaveText('Coba lagi dalam 0:30')
  await button(page, 'Batal').click()
  await openAnyway(page).click()
  await expect(page.getByRole('timer')).toHaveText(/^Coba lagi dalam 0:(30|2\d)$/)
  await page.clock.runFor(30_000)
  await button(page, 'Batal').click()

  await saveBackup(page).click()
  await typePin(page, '1234')
  await expect(button(page, 'Unduh')).toBeVisible()
  // The file has everything in it, so the lock is there for it too. Afterwards it is still ready.
  await leaveFor(page, '02:00')
  await expect(enterPin(page)).toBeVisible()
  await expect(button(page, 'Unduh')).toBeHidden()
  await typePin(page, '1234')
  const file = await download(page, 'Unduh')
  expect((await exported(file)).data.settings.map((row: { key: string }) => row.key)).not.toContain('pinHash')

  await button(page, 'Tutup').click()
  await openAnyway(page).click()
  await expect(enterPin(page)).toBeVisible()
  await expect(page.locator('body')).not.toContainText('Rp')
  await typePin(page, '1234')
  // Once is enough: the app is open now.
  await expect(main(page)).toContainText('Rp 250.000')
})

test('a sheet that fails does not come back after "Muat ulang"', async ({ page }) => {
  await onboard(page, 250_000)
  await spend(page, 20_000)
  const [expense] = (await allData(page)).transactions as { id: string }[]
  await putRows(page, { transactions: [{ ...expense, date: { a: 1 }, id: 'bad' }] })
  await page.goto('/statistik?edit=bad')
  await expect(page.getByRole('heading', { name: 'Aplikasi tidak bisa dibuka seperti biasa' })).toBeVisible()
  await reload(page).click()
  await expect(page).toHaveURL('/')
})

test.describe('when it cannot be known whether there is a PIN', () => {
  const nothingElse = async (page: Page) => {
    await expect(page.getByText('Data di HP ini belum bisa dibaca')).toBeVisible()
    await expect(reload(page)).toBeVisible()
    await expect(saveBackup(page)).toHaveCount(0)
    await expect(openAnyway(page)).toHaveCount(0)
  }

  test('because the data cannot be opened, there is only "Muat ulang"', async ({ page }) => {
    await onboard(page, 250_000)
    await setPin(page, '1234')
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('works')) IDBFactory.prototype.open = () => { throw new DOMException('Ended by the test', 'UnknownError') }
    })
    await page.goto('/')
    await nothingElse(page)
    await page.evaluate(() => sessionStorage.setItem('works', 'yes'))
    await reload(page).click()
    await expect(enterPin(page)).toBeVisible()
  })

  test('because the data does not answer, that is said after a while, and the app opens if it does so after all', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-30T12:00:00+07:00') })
    await onboard(page, 250_000)
    await page.addInitScript(() => {
      const { open } = IDBFactory.prototype
      const waiting: (() => void)[] = []
      Object.assign(window, { answer: () => waiting.forEach((go) => go()) })
      // As an iPhone sometimes does: neither an answer nor an error.
      IDBFactory.prototype.open = function (...args) {
        const request = new EventTarget() as IDBOpenDBRequest
        waiting.push(() => {
          const real = open.apply(this, args)
          for (const type of ['success', 'error', 'upgradeneeded', 'blocked'] as const)
            real.addEventListener(type, (e) => {
              Object.defineProperties(request, { result: { value: type === 'error' ? undefined : real.result, configurable: true }, transaction: { value: real.transaction, configurable: true } })
              ;(request as unknown as Record<string, (e: Event) => void>)[`on${type}`]?.(e)
            })
        })
        return request
      }
    })
    await page.goto('/')
    await page.clock.runFor(10_000)
    await expect(reload(page)).toHaveCount(0)
    await page.clock.runFor(10_000)
    await nothingElse(page)
    await page.evaluate(() => (window as unknown as { answer: () => void }).answer())
    await expect(main(page)).toContainText('Rp 250.000')
  })
})
