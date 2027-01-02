import type { Locator, Page } from '@playwright/test'
import { button, main, onboard, putRows, swipe } from './helpers.ts'
import { expect, test } from './test.ts'

// Going back, or staying after the question about unsaved changes, leaves a screen where it was, also
// when its list comes in a moment later. What is opened with a link or the bar at the bottom starts at the top.

const NOON = new Date('2026-12-30T12:00:00+07:00')
const CATEGORIES = ['food', 'transport', 'fun', 'health', 'bills', 'groceries', 'housing', 'education']

/** A screen so low that every page scrolls, and more transactions than Riwayat has at first. */
async function useApp(page: Page) {
  await page.setViewportSize({ width: 412, height: 420 })
  await page.clock.install({ time: NOON })
  await onboard(page, 1_000_000)
  const createdAt = NOON.getTime()
  await putRows(page, {
    budgets: [{ id: 'b1', categoryId: '__total__', period: '2026-12', amount: 2_000_000, autoRepeat: true, alerted80: false, alerted100: false }],
    transactions: Array.from({ length: 200 }, (_, i) => ({
      id: `tx${i}`, type: 'expense', amount: 1_000 + i, categoryId: `cat-${CATEGORIES[i % 8]}`, walletId: 'wallet-cash', date: `2026-12-${String((i % 28) + 1).padStart(2, '0')}`, time: '10:00', note: `Makan ${i}`, createdAt: createdAt - i, updatedAt: createdAt,
    })),
  })
  await page.goto('/')
  await onScreen(page, 'Beranda')
}

const onScreen = (page: Page, title: string) => expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible()
const scrolled = (page: Page) => page.evaluate(() => Math.round(window.scrollY))
/** Scrolls as far as this, in parts when a list only gets its next ones at its end. */
const scrollTo = (page: Page, y: number) =>
  expect
    .poll(async () => {
      await page.evaluate((to) => window.scrollTo(0, to), y)
      await page.waitForTimeout(50)
      return scrolled(page)
    })
    .toBe(y)
/** The page comes to this place, and stays there. */
async function expectAt(page: Page, y: number, what?: string) {
  await expect.poll(() => scrolled(page), what).toBe(y)
  await page.waitForTimeout(300)
  expect(await scrolled(page), what).toBe(y)
}
/** Everywhere the page goes from now on. */
async function watchMoves(page: Page) {
  await page.waitForTimeout(100)
  await page.evaluate(() => {
    const moves: number[] = []
    addEventListener('scroll', () => moves.push(Math.round(scrollY)))
    Object.assign(window, { moves })
  })
  return () => page.evaluate(() => (window as unknown as { moves: number[] }).moves)
}
/** Without bringing it into view first, as a click would. */
const tap = (link: Locator) => link.first().dispatchEvent('click')
const link = (page: Page, path: string) => page.locator(`main a[href="${path}"]`)
const tab = (page: Page, name: string) => page.getByRole('navigation').getByRole('link', { name, exact: true })
const exportLink = (page: Page) => page.locator('header').getByRole('link', { name: /^Simpan transaksi/ })
const back = (page: Page) => button(page, 'Kembali').click()

const SCREENS: { title: string; path: string; at: number; leave: (page: Page) => Locator; to: string }[] = [
  { title: 'Beranda', path: '/', at: 300, leave: (page) => link(page, '/lainnya/budget'), to: 'Budget' },
  { title: 'Lainnya', path: '/lainnya', at: 200, leave: (page) => link(page, '/lainnya/pengaturan'), to: 'Pengaturan' },
  { title: 'Statistik', path: '/statistik?view=month', at: 900, leave: exportLink, to: 'Backup & Ekspor' },
  // Beyond the first 50, and beyond the 50 after those.
  { title: 'Riwayat', path: '/riwayat', at: 9_000, leave: exportLink, to: 'Backup & Ekspor' },
]

for (const { title, path, at, leave, to } of SCREENS) {
  test(`going back to ${title} ends where it was left, and what was opened in between starts at the top`, async ({ page }) => {
    await useApp(page)
    await page.goto(path)
    await onScreen(page, title)
    await scrollTo(page, at)
    await tap(leave(page))
    await onScreen(page, to)
    await expectAt(page, 0, to)
    await back(page)
    await onScreen(page, title)
    await expectAt(page, at, 'after "Kembali"')

    // The same with the back button or swipe of the phone, and from a tab.
    await tab(page, title === 'Lainnya' ? 'Beranda' : 'Lainnya').click()
    await expectAt(page, 0, 'a tab')
    await page.goBack()
    await onScreen(page, title)
    await expectAt(page, at, 'after the back button')
  })
}

for (const { from, at, open, screen, change, put } of [
  { from: 'Lainnya', at: 200, open: '/lainnya/pengaturan', screen: 'Pengaturan', change: /Sembunyikan nominal/, put: 250 },
  { from: 'Beranda', at: 300, open: '/lainnya/budget', screen: 'Budget', change: /Ulangi otomatis/, put: 120 },
]) {
  test(`the question about unsaved changes on ${screen} moves neither that screen nor ${from}`, async ({ page }) => {
    await useApp(page)
    if (from !== 'Beranda') await tab(page, from).click()
    await onScreen(page, from)
    await scrollTo(page, at)
    /** Opens the screen, changes something on it and wants to leave. */
    const leave = async () => {
      await tap(link(page, open))
      await onScreen(page, screen)
      await page.getByRole('checkbox', { name: change }).click()
      await scrollTo(page, put)
      const moves = await watchMoves(page)
      await back(page)
      await expect(page.getByText('Simpan perubahan dulu?')).toBeVisible()
      // Not even for a moment: the router goes back and forth before the question is there.
      expect(await moves()).toEqual([])
    }

    await leave()
    await button(page, 'Keluar tanpa menyimpan').click()
    await onScreen(page, from)
    await expectAt(page, at, 'left without saving')

    await leave()
    await button(page, 'Simpan & keluar').click()
    await onScreen(page, from)
    await expectAt(page, at, 'saved and left')

    await leave()
    await button(page, 'Tetap di sini').click()
    await expect(page.locator('dialog[open]')).toHaveCount(0)
    await onScreen(page, screen)
    await expectAt(page, put, 'stayed')
    await button(page, 'Simpan perubahan').click()
    await expect(button(page, 'Simpan perubahan')).toHaveCount(0)
    await back(page)
    await onScreen(page, from)
    await expectAt(page, at, 'stayed, saved and then left')
  })
}

test('the bar at the bottom and every link open a screen at its top, also one that is open already', async ({ page }) => {
  await useApp(page)
  const opens = async (way: Locator, title: string) => {
    await tap(way)
    await onScreen(page, title)
    await expectAt(page, 0, title)
  }
  const at = async (title: string, y: number) => {
    await opens(tab(page, title), title)
    await scrollTo(page, y)
  }
  await at('Beranda', 300)
  await opens(link(page, '/lainnya/dompet/wallet-cash'), 'Cash')
  await back(page)
  await expectAt(page, 300)
  await opens(link(page, '/riwayat'), 'Riwayat')
  await scrollTo(page, 2_000)
  await opens(tab(page, 'Statistik'), 'Statistik')
  await at('Riwayat', 2_000)
  await opens(tab(page, 'Lainnya'), 'Lainnya')
  for (const [path, title] of [['/lainnya/kategori', 'Kategori'], ['/pengingat', 'Pengingat']]) {
    await at('Lainnya', 200)
    await opens(link(page, path), title)
    await page.goBack()
  }

  // The tab of the screen that is open. With a filter in its address, it is the same screen without one.
  await at('Riwayat', 2_000)
  await opens(tab(page, 'Riwayat'), 'Riwayat')
  await opens(tab(page, 'Statistik'), 'Statistik')
  await opens(main(page).getByRole('button', { name: /^Kesehatan/ }), 'Riwayat')
  await scrollTo(page, 250)
  await expect(button(page, 'Filter, 3 aktif')).toBeVisible()
  await opens(tab(page, 'Riwayat'), 'Riwayat')
  await expect(button(page, 'Filter')).toBeVisible()
  await scrollTo(page, 800)
  await page.goBack()
  await expect(button(page, 'Filter, 3 aktif')).toBeVisible()
  await expectAt(page, 250, 'back to the filter')
})

test('a filter and a sheet leave the screen where it is', async ({ page }) => {
  await useApp(page)
  await page.goto('/riwayat')
  await onScreen(page, 'Riwayat')
  await scrollTo(page, 900)
  await tap(button(page, 'Pengeluaran'))
  await expect(page).toHaveURL(/type=expense/)
  await page.waitForTimeout(300)
  // The card above the list is lower with a filter. Chromium may move the page along with it, so that the list stays.
  const at = await scrolled(page)
  expect(at).toBeGreaterThan(600)
  await tap(main(page).getByText('Makan 20'))
  await expect(page.getByRole('dialog', { name: 'Ubah Transaksi' })).toBeVisible()
  await page.goBack()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expectAt(page, at, 'a sheet')
  // What was chosen last is where the screen was left, although nothing was scrolled since.
  await tap(exportLink(page))
  await onScreen(page, 'Backup & Ekspor')
  await back(page)
  await expectAt(page, at, 'after the filter')
})

/** Keeps the database busy until the returned function is called, so that the screens get their data late. */
async function holdDatabase(page: Page) {
  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve) => {
      const open = indexedDB.open('money-tracker')
      open.onsuccess = () => resolve(open.result)
    })
    const settings = database.transaction([...database.objectStoreNames], 'readwrite').objectStore('settings')
    const state = Object.assign(window, { held: true })
    await new Promise<void>((begun) => {
      const goOn = () => {
        begun()
        if (state.held) settings.get('').onsuccess = goOn
        else database.close()
      }
      settings.get('').onsuccess = goOn
    })
  })
  return () => page.evaluate(() => void Object.assign(window, { held: false }))
}

for (const { title, path, at } of SCREENS.filter(({ path }) => path !== '/lainnya')) {
  test(`${title} gets back to its place once its data is there, unless a finger moves it before that`, async ({ page }) => {
    await useApp(page)
    await page.goto(path)
    await onScreen(page, title)
    await scrollTo(page, at)
    const leave = async () => {
      await tap(tab(page, 'Lainnya'))
      await onScreen(page, 'Lainnya')
      await scrollTo(page, 150)
    }
    /** Back on a screen without anything on it yet. */
    const comeBack = async () => {
      await page.goBack()
      await onScreen(page, title)
      await page.waitForTimeout(300)
      expect(await scrolled(page)).toBeLessThan(at)
    }
    /** Until 3 s after a screen is gone, Dexie still has its data at once. */
    const stayAway = async () => {
      await leave()
      await page.clock.runFor(4_000)
      return holdDatabase(page)
    }
    let release = await stayAway()
    await comeBack()
    // Gone again before there was anything to see, and back once more.
    await leave()
    await comeBack()
    // A tap that moves nothing, such as a second one where "Kembali" was.
    await page.touchscreen.tap(38, 32)
    await release()
    await expectAt(page, at, 'late')

    release = await stayAway()
    await comeBack()
    await swipe(page, { x: 200, y: 200 }, { up: 30 })
    await page.waitForTimeout(300)
    const here = await scrolled(page)
    await release()
    await expect(main(page)).toContainText('Rp ')
    await expectAt(page, here, 'moved by a finger')
  })
}

test('the place of a screen survives a reload of the one after it', async ({ page }) => {
  await useApp(page)
  await scrollTo(page, 300)
  await tap(tab(page, 'Lainnya'))
  await onScreen(page, 'Lainnya')
  await scrollTo(page, 200)
  await tap(link(page, '/lainnya/pengaturan'))
  await onScreen(page, 'Pengaturan')
  await page.reload()
  await onScreen(page, 'Pengaturan')
  await back(page)
  await onScreen(page, 'Lainnya')
  await expectAt(page, 200)
  await page.goBack()
  await onScreen(page, 'Beranda')
  await expectAt(page, 300)
})

test('another language leaves Pengaturan where it was, and the screen before it too', async ({ page }) => {
  await useApp(page)
  await tab(page, 'Lainnya').click()
  await onScreen(page, 'Lainnya')
  await scrollTo(page, 200)
  await tap(link(page, '/lainnya/pengaturan'))
  await onScreen(page, 'Pengaturan')
  const choose = async (language: string, save: string, title: string) => {
    await tap(page.getByRole('radio', { name: language }))
    await scrollTo(page, 600)
    await tap(button(page, save))
    await onScreen(page, title)
    await expectAt(page, 600, language)
  }
  await choose('English', 'Simpan perubahan', 'Settings')
  // After a start of the app on this screen as well.
  await page.reload()
  await onScreen(page, 'Settings')
  await choose('Bahasa Indonesia', 'Save changes', 'Pengaturan')
  await back(page)
  await onScreen(page, 'Lainnya')
  await expectAt(page, 200, 'Lainnya')
})

test('a sheet that closes because of a jump to another screen leaves that one in its place', async ({ page }) => {
  await useApp(page)
  for (const at of [0, 200]) {
    await tab(page, 'Lainnya').click()
    await onScreen(page, 'Lainnya')
    await scrollTo(page, at)
    await tab(page, 'Riwayat').click()
    await onScreen(page, 'Riwayat')
    await scrollTo(page, 1_000)
    await tap(main(page).getByText('Makan 20'))
    await expect(page.getByRole('dialog', { name: 'Ubah Transaksi' })).toBeVisible()
    // Two steps at once, as in the list of a browser's own back button.
    await page.evaluate(() => history.go(-2))
    await onScreen(page, 'Lainnya')
    await expect(page.locator('dialog[open]')).toHaveCount(0)
    await expectAt(page, at)
  }
})
