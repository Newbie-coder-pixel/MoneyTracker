import type { Page } from '@playwright/test'
import { allData, button, onboard, putRows } from './helpers.ts'
import { expect, test } from './test.ts'

test('settings wait for "Simpan perubahan", can be discarded, and leaving asks first', async ({ page }) => {
  await onboard(page, 25000)
  await page.getByRole('link', { name: 'Lainnya' }).click()
  await page.getByRole('link', { name: /Pengaturan/ }).click()
  const save = page.getByRole('button', { name: 'Simpan perubahan' })
  await expect(page.getByRole('heading', { name: 'Pengaturan' })).toBeVisible()
  await expect(save).toHaveCount(0)

  // The bar appears for a real change only: switching back leaves nothing to save.
  await page.getByRole('radio', { name: /Tanggal tetap/ }).click()
  await expect(save).toBeVisible()
  await page.getByRole('radio', { name: /Tidak tentu/ }).click()
  await expect(save).toHaveCount(0)

  // "Batalkan" puts the stored values back.
  await page.getByRole('radio', { name: /Tanggal tetap/ }).click()
  await page.getByRole('button', { name: 'Batalkan' }).click()
  await expect(save).toHaveCount(0)
  await expect(page.getByRole('radio', { name: /Tidak tentu/ })).toHaveAttribute('aria-checked', 'true')

  // Leaving with unsaved changes asks; "Tetap di sini" keeps the draft.
  await page.getByRole('checkbox', { name: /Sembunyikan nominal/ }).check()
  await page.getByRole('button', { name: 'Kembali' }).click()
  await expect(page.getByText('Simpan perubahan dulu?')).toBeVisible()
  await page.getByRole('button', { name: 'Tetap di sini' }).click()
  await expect(page.getByRole('heading', { name: 'Pengaturan' })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /Sembunyikan nominal/ })).toBeChecked()

  // "Simpan & keluar" stores it and goes on.
  await page.getByRole('button', { name: 'Kembali' }).click()
  await page.getByRole('button', { name: 'Simpan & keluar' }).click()
  await expect(page.getByRole('heading', { name: 'Lainnya' })).toBeVisible()
  await page.getByRole('link', { name: 'Beranda' }).click()
  await expect(page.getByText('Rp ••••••').first()).toBeVisible()
})

test('a saved payday survives a reload', async ({ page }) => {
  await onboard(page, 25000)
  await page.goto('/lainnya/pengaturan')
  await page.getByRole('radio', { name: /Tanggal tetap/ }).click()
  await page.getByRole('button', { name: 'Simpan perubahan' }).click()
  await expect(page.getByText('Perubahan disimpan')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Simpan perubahan' })).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('radio', { name: /Tanggal tetap/ })).toHaveAttribute('aria-checked', 'true')
})

/** Where the page is, once it has stopped moving. */
const placeOf = async (page: Page) => {
  await page.waitForTimeout(300)
  return page.evaluate(() => Math.round(window.scrollY))
}

test('"Simpan & keluar" leaves Pengaturan after a change of the language as well', async ({ page }) => {
  // So low that every screen scrolls.
  await page.setViewportSize({ width: 412, height: 420 })
  await onboard(page, 25000)
  const choose = (language: string) => page.getByRole('radio', { name: language }).click()
  const title = (name: string) => page.getByRole('heading', { level: 1, name, exact: true })
  const question = (name: string) => page.getByRole('dialog', { name })
  await page.getByRole('navigation').getByRole('link', { name: 'Lainnya' }).click()
  await expect(title('Lainnya')).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, 200))
  expect(await placeOf(page)).toBe(200)
  await page.getByRole('link', { name: /^Pengaturan/ }).dispatchEvent('click')

  // Back to the screen it came from, which is in the new language and where it was left.
  await choose('English')
  await button(page, 'Kembali').click()
  await expect(question('Simpan perubahan dulu?')).toBeVisible()
  await button(page, 'Simpan & keluar').click()
  await expect(title('More')).toBeVisible()
  await expect(page).toHaveURL(/\/lainnya$/)
  await expect(page.getByText('Changes saved')).toBeVisible()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  expect(await placeOf(page)).toBe(200)

  // Through a link, which opens the next screen at its top. From there, one "Kembali" is enough to be back.
  await page.getByRole('link', { name: /^Settings/ }).dispatchEvent('click')
  await choose('Bahasa Indonesia')
  await page.getByRole('link', { name: 'Manage categories' }).click()
  expect(await placeOf(page)).toBeGreaterThan(0)
  await expect(question('Save your changes?')).toBeVisible()
  await button(page, 'Save & leave').click()
  await expect(title('Kategori')).toBeVisible()
  await expect(page.getByText('Perubahan disimpan')).toBeVisible()
  await expect(button(page, 'Makan & Minum')).toBeVisible()
  expect(await placeOf(page)).toBe(0)
  await button(page, 'Kembali').click()
  await expect(title('Pengaturan')).toBeVisible()
  await expect(page.getByRole('radio', { name: 'Bahasa Indonesia' })).toHaveAttribute('aria-checked', 'true')
  await expect(button(page, 'Simpan perubahan')).toHaveCount(0)

  // Without leaving, it stays there, as before.
  await choose('English')
  await button(page, 'Simpan perubahan').click()
  await expect(title('Settings')).toBeVisible()
  // The one from before may still be there.
  await expect(page.getByText('Changes saved').last()).toBeVisible()
})

/** Nothing can be stored in the settings until what this gives is called, as on a phone that is busy. */
async function holdSettings(page: Page) {
  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve) => {
      const open = indexedDB.open('money-tracker')
      open.onsuccess = () => resolve(open.result)
    })
    const settings = database.transaction('settings', 'readwrite').objectStore('settings')
    let held = true
    Object.assign(window, { letGo: () => (held = false) })
    const keepBusy = () => (held ? (settings.get('monthStartDay').onsuccess = keepBusy) : database.close())
    keepBusy()
  })
  return () => page.evaluate(() => (window as unknown as { letGo: () => void }).letGo())
}

for (const answer of ['Tetap di sini', 'Keluar tanpa menyimpan']) {
  test(`"${answer}" while "Simpan & keluar" is still saving loses nothing of it, not even the language`, async ({ page }) => {
    await onboard(page, 25000)
    await page.goto('/lainnya')
    await page.getByRole('link', { name: /^Pengaturan/ }).click()
    await page.getByRole('checkbox', { name: /Sembunyikan nominal/ }).check()
    await page.getByRole('radio', { name: 'English' }).click()
    await button(page, 'Kembali').click()
    const letGo = await holdSettings(page)
    await button(page, 'Simpan & keluar').click()
    await button(page, answer).click()
    await expect(page.locator('dialog[open]')).toHaveCount(0)
    await letGo()
    await expect(page.getByText('Changes saved')).toBeVisible()
    await expect(page.getByRole('heading', { level: 1, name: answer === 'Tetap di sini' ? 'Settings' : 'More' })).toBeVisible()
    await expect(button(page, 'Save changes')).toHaveCount(0)
    expect((await allData(page)).settings).toContainEqual({ key: 'hideBalance', value: true })
  })
}

type Stored = Record<string, unknown>
const SCHEDULE = {
  id: 'kos', name: 'Kos', template: { type: 'expense', amount: 900_000, categoryId: 'cat-housing', walletId: 'wallet-cash', note: '' }, frequency: 'monthly', interval: 1, dayOfMonth: 31, startDate: '2099-01-31', mode: 'auto', paused: false, createdAt: 1,
}

// Pengaturan and Budget, the other two with this bar, are in scroll-position.spec.ts.
for (const { screen, path, change, table, isStored } of [
  {
    screen: 'Kategori',
    path: '/lainnya/kategori',
    change: (page: Page) => button(page, 'Turunkan Makan & Minum').click(),
    table: 'categories',
    isStored: (rows: Stored[]) => rows.find(({ id }) => id === 'cat-food')!.order === 1,
  },
  {
    screen: 'Pengingat',
    path: '/pengingat',
    // From 21:00, the default.
    change: (page: Page) => page.getByRole('spinbutton', { name: 'Jam' }).press('ArrowUp'),
    table: 'settings',
    isStored: (rows: Stored[]) => rows.find(({ key }) => key === 'dailyReminderTime')?.value === '20:00',
  },
  {
    screen: 'Transaksi Rutin',
    path: '/lainnya/rutin',
    change: (page: Page) => page.getByLabel('Jeda Kos').click(),
    table: 'recurring',
    isStored: (rows: Stored[]) => rows[0].paused === true,
  },
]) {
  test(`"Simpan & keluar" stores what was changed on ${screen} and leaves`, async ({ page }) => {
    await onboard(page, 25000)
    await putRows(page, { recurring: [SCHEDULE] })
    const stored = async () => isStored((await allData(page))[table] as Stored[])
    await page.goto('/lainnya')
    await page.locator(`main a[href="${path}"]`).first().click()
    await expect(page.getByRole('heading', { level: 1, name: screen })).toBeVisible()
    await change(page)
    await expect(button(page, 'Simpan perubahan')).toBeVisible()
    await button(page, 'Kembali').click()
    await expect(page.getByText('Simpan perubahan dulu?')).toBeVisible()
    expect(await stored()).toBe(false)
    await button(page, 'Simpan & keluar').click()
    await expect(page.getByRole('heading', { level: 1, name: 'Lainnya' })).toBeVisible()
    await expect(page.locator('dialog[open]')).toHaveCount(0)
    expect(await stored()).toBe(true)
  })
}
