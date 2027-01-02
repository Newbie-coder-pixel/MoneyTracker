import type { Locator, Page } from '@playwright/test'
import { button, hideApp, main, onboard, putRows, setPin, showApp, swipe, typePin } from './helpers.ts'
import { expect, test } from './test.ts'

// The page behind a sheet, a dropdown or the PIN screen stays where it is, while a long sheet still
// scrolls. Two guards see to that ("Sheets" in index.css), because an iPhone doesn't always follow
// the first one, so each of them has to do it on its own as well.

const NOON = new Date('2026-12-30T12:00:00+07:00')
const filters = (page: Page) => page.getByRole('dialog', { name: 'Filter' })
/** Not by its role, because the PIN screen hides it. */
const categories = (page: Page) => page.locator('dialog[open]', { has: page.locator('[role="listbox"]') })
const lock = (page: Page) => page.getByRole('dialog', { name: 'Masukkan PIN' })

/** More transactions than fit on the screen. */
const addTransactions = (page: Page) =>
  putRows(page, {
    transactions: Array.from({ length: 40 }, (_, i) => ({
      id: `tx${i}`, type: 'expense', amount: 1_000, categoryId: 'cat-food', walletId: 'wallet-cash', date: '2026-12-29', time: '10:00', note: `Makan ${i}`, createdAt: NOON.getTime(), updatedAt: NOON.getTime(),
    })),
  })

/** How far something is scrolled, once it has come to rest. */
const restsAt = (place: Locator) =>
  place.evaluate(async (el) => {
    const frame = () => new Promise(requestAnimationFrame)
    for (let last = NaN; last !== el.scrollTop; ) {
      last = el.scrollTop
      for (let i = 0; i < 5; i++) await frame()
    }
    return Math.round(el.scrollTop)
  })
const pageAt = (page: Page) => restsAt(page.locator('html'))

/** Where a finger starts: in the lower half of the screen, and above every sheet. */
const LOW = { x: 200, y: 600 }
const ABOVE = { x: 200, y: 20 }

const middle = async (place: Locator) => {
  const box = (await place.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** Riwayat, scrolled down by a swipe; returns how far. That it scrolls is what makes the rest mean something. */
async function scrollDown(page: Page) {
  await expect(main(page).getByText('Makan 35')).toBeVisible()
  await swipe(page, LOW, { up: 500 })
  const at = await pageAt(page)
  expect(at).toBeGreaterThan(300)
  return at
}

/** Waits until a sheet has slid in. */
async function slidIn(sheet: Locator) {
  await expect(sheet).toBeVisible()
  await sheet.evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)))
}
/** Its button is above the visible part, and a click would scroll there. */
async function openFilters(page: Page) {
  await page.getByRole('button', { name: /^Filter/ }).dispatchEvent('click')
  await slidIn(filters(page))
}
/** A dropdown over that sheet, with more in it than fits. */
async function openCategories(page: Page) {
  await filters(page).getByRole('button', { name: /^Kategori/ }).click()
  await slidIn(categories(page))
}
async function close(sheet: Locator, name: string) {
  await sheet.getByRole('button', { name }).click()
  await expect(sheet).toBeHidden()
}

/** What an iPhone is told to do with a finger that goes up or down on a dialog. */
const guardOf = (dialog: Locator) => dialog.evaluate((el) => [getComputedStyle(el).touchAction, getComputedStyle(el).overscrollBehaviorY])
const GUARDED = ['pan-x pinch-zoom', 'contain']

/** Rules that win from the app's own. */
const addRules = (page: Page, rules: string) =>
  page.evaluate((text) => {
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(text)
    document.adoptedStyleSheets = [sheet]
  }, rules)

for (const { guards, rules, nextToLong = true } of [
  { guards: 'both guards', rules: '' },
  { guards: 'nothing but a page that cannot scroll', rules: 'dialog, dialog::backdrop { touch-action: auto !important; overscroll-behavior: auto !important }' },
  // Chromium gives a backdrop the touch-action of its dialog, and a long one is free to scroll. WebKit has one for each.
  { guards: 'nothing but the guard on the sheet', rules: 'html { overflow: visible !important }', nextToLong: false },
]) {
  test(`the page behind a sheet stays where it is, with ${guards}`, async ({ page }) => {
    await page.clock.install({ time: NOON })
    await onboard(page, 1_000_000)
    await addTransactions(page)
    await page.goto('/riwayat')
    await addRules(page, rules)
    const at = await scrollDown(page)
    const staysFor = async (from: { x: number; y: number }, what: string) => {
      for (const up of [250, -500]) {
        await swipe(page, from, { up })
        expect(await pageAt(page), what).toBe(at)
      }
    }

    await openFilters(page)
    await staysFor(await middle(filters(page).getByRole('heading', { name: 'Filter' })), 'on a short sheet')
    await staysFor(ABOVE, 'next to the sheet')

    // The dropdown scrolls to its end, and nothing goes on from there.
    await openCategories(page)
    const list = categories(page)
    for (let i = 0; i < 5; i++) await swipe(page, LOW, { up: 400 })
    const end = await list.evaluate((el) => el.scrollHeight - el.clientHeight)
    expect(end).toBeGreaterThan(100)
    expect(await restsAt(list)).toBe(end)
    await expect(button(page, 'Batal')).toBeInViewport()
    expect(await pageAt(page), 'below a long dropdown').toBe(at)
    for (let i = 0; i < 5; i++) await swipe(page, LOW, { up: -400 })
    expect(await restsAt(list)).toBe(0)
    expect(await pageAt(page), 'above a long dropdown').toBe(at)
    if (nextToLong) await staysFor(ABOVE, 'next to the dropdown')

    // The sheet under it is still guarded, and with that one gone the page scrolls again.
    await close(list, 'Batal')
    await staysFor(await middle(filters(page).getByRole('heading', { name: 'Filter' })), 'after the dropdown')
    await close(filters(page), 'Tutup')
    expect(await pageAt(page)).toBe(at)
    await swipe(page, LOW, { up: -200 })
    expect(await pageAt(page)).toBeLessThan(at)
  })
}

test('with the keyboard open a sheet can be moved, and the page is back in its place once it closes', async ({ page }) => {
  await page.clock.install({ time: NOON })
  await onboard(page, 1_000_000)
  await addTransactions(page)
  await page.goto('/riwayat')
  const at = await scrollDown(page)
  await openFilters(page)
  expect(await guardOf(filters(page))).toEqual(GUARDED)

  // The buttons may be under the keyboard, so whoever types can get there.
  await filters(page).getByLabel('Nominal min.').click()
  expect(await guardOf(filters(page))).toEqual(['auto', 'auto'])
  // An iPhone moves the page to show the field, and leaves it there. So it does below a second sheet.
  await page.evaluate(() => scrollBy(0, 120))
  await openCategories(page)
  expect(await guardOf(filters(page))).toEqual(GUARDED)
  await page.evaluate(() => scrollBy(0, 50))
  await close(categories(page), 'Batal')
  expect(await pageAt(page)).toBe(at + 120)
  await close(filters(page), 'Tutup')
  expect(await pageAt(page)).toBe(at)
})

test('a sheet that closes because of a jump to another screen does not move that one', async ({ page }) => {
  await page.clock.install({ time: NOON })
  await onboard(page, 1_000_000)
  await addTransactions(page)
  await page.goto('/')
  await page.getByRole('link', { name: 'Riwayat' }).click()
  await scrollDown(page)
  await main(page).getByText('Makan 20').click()
  await slidIn(page.getByRole('dialog', { name: 'Ubah Transaksi' }))
  // Two steps at once, as in the list of a browser's own back button.
  await page.evaluate(() => history.go(-2))
  await expect(page.getByRole('heading', { name: 'Beranda' })).toBeVisible()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  expect(await pageAt(page)).toBe(0)
})

/** WebKit opens a dialog where it was scrolled to the last time. Chromium doesn't, so here it has to. */
const openWhereItWas = (page: Page) =>
  page.addInitScript(() => {
    const places = new WeakMap<EventTarget, number>()
    addEventListener('scroll', ({ target }) => target instanceof HTMLDialogElement && places.set(target, target.scrollTop), true)
    const { showModal } = HTMLDialogElement.prototype
    HTMLDialogElement.prototype.showModal = function () {
      showModal.call(this)
      this.scrollTop = places.get(this) ?? 0
    }
  })

test('a sheet opens at its top, however far it was scrolled before, and so does every step of a form in it', async ({ page }) => {
  await openWhereItWas(page)
  await page.clock.install({ time: NOON })
  await onboard(page, 1_000_000)
  // So low that there is more in them than fits.
  await page.setViewportSize({ width: 412, height: 420 })
  await page.goto('/riwayat')
  const startsAtTop = async (sheet: Locator, title: Locator) => {
    expect(await restsAt(sheet)).toBe(0)
    await expect(title).toBeInViewport({ ratio: 1 })
    // Not with a finger: what may be left of a swipe would move the next step.
    await sheet.evaluate((el) => el.scrollTo(0, 250))
    expect(await restsAt(sheet)).toBeGreaterThan(100)
  }
  for (let time = 0; time < 2; time++) {
    await openFilters(page)
    await startsAtTop(filters(page), filters(page).getByRole('heading', { name: 'Filter' }))
    // "Tutup" is out of sight now. This is the same as a tap next to the sheet.
    await page.keyboard.press('Escape')
    await expect(filters(page)).toBeHidden()
  }

  await page.goto('/?add=expense')
  const form = page.getByRole('dialog', { name: 'Tambah Transaksi' })
  const kind = form.getByRole('button', { name: /^Jenis transaksi/ })
  await slidIn(form)
  await startsAtTop(form, kind)
  await button(page, 'Cicilan & Utang').click()
  await expect(button(page, '5')).toBeAttached()
  await startsAtTop(form, kind)
  await button(page, '5').click()
  await form.getByRole('button', { name: /^Lanjut/ }).click()
  await expect(form.getByRole('textbox', { name: 'Catatan' })).toBeAttached()
  await startsAtTop(form, kind)
})

test('a dropdown opens at its top as well, unless what was chosen is out of sight there', async ({ page }) => {
  await openWhereItWas(page)
  await page.clock.install({ time: NOON })
  await onboard(page, 1_000_000)
  await page.goto('/riwayat')
  await openFilters(page)
  const list = categories(page)
  const choices = list.getByRole('option')
  const opens = async () => {
    await openCategories(page)
    await expect(list.locator('p').filter({ hasText: 'Kategori' })).toBeAttached()
    return restsAt(list)
  }
  expect(await opens()).toBe(0)
  await choices.last().click()
  expect(await opens()).toBeGreaterThan(100)
  await expect(choices.last()).toBeInViewport({ ratio: 1 })
  // One in the lower half of the screen, which is in sight from the top.
  const low = choices.nth(8)
  await low.click()
  expect(await opens()).toBe(0)
  await expect(low).toBeInViewport({ ratio: 1 })
  await expect(low).toHaveAttribute('aria-selected', 'true')
})

test('the guard takes no touch away: what scrolls sideways, pickers and the selection of text go on working', async ({ page }) => {
  await page.clock.install({ time: NOON })
  await onboard(page, 1_000_000)
  await addTransactions(page)
  await page.goto('/riwayat')
  const at = await scrollDown(page)
  await openFilters(page)
  // No sheet has a row that scrolls sideways yet.
  await filters(page).evaluate((sheet) => {
    const row = sheet.firstElementChild!.appendChild(document.createElement('div'))
    row.id = 'row'
    row.style.overflowX = 'auto'
    const content = row.appendChild(document.createElement('div'))
    content.style.width = '2000px'
    content.style.height = '48px'
  })
  const row = page.locator('#row')
  await swipe(page, await middle(row), { left: 300 })
  await expect.poll(() => row.evaluate((el) => el.scrollLeft)).toBeGreaterThan(200)
  await swipe(page, await middle(row), { up: 200 })
  expect(await pageAt(page)).toBe(at)

  // What the phone does by itself ends as soon as a page takes the touch.
  await page.evaluate(() => {
    for (const type of ['touchstart', 'touchmove', 'touchend']) addEventListener(type, (e) => e.defaultPrevented && document.body.setAttribute('data-taken', type))
  })
  for (const place of [filters(page).getByLabel('Dari tanggal'), filters(page).getByRole('button', { name: /^Dompet/ }), filters(page).getByRole('heading', { name: 'Filter' })]) {
    await swipe(page, await middle(place), { up: 60 })
    expect(await place.evaluate((el) => getComputedStyle(el).userSelect)).not.toBe('none')
  }
  await expect(page.locator('body')).not.toHaveAttribute('data-taken')
  const date = filters(page).getByLabel('Dari tanggal')
  await date.tap()
  await expect(date).toBeFocused()
})

test('the PIN screen and the cover keep the page and the sheet below them where they are', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
  await page.clock.install({ time: NOON })
  await onboard(page, 1_000_000)
  await addTransactions(page)
  await setPin(page, '1234')
  await page.goto('/riwayat')
  await typePin(page, '1234')
  const at = await scrollDown(page)
  await openFilters(page)
  await openCategories(page)
  await swipe(page, LOW, { up: 150 })
  const listAt = await restsAt(categories(page))
  expect(listAt).toBeGreaterThan(50)
  const nothingMoved = async () => expect([await pageAt(page), await restsAt(categories(page))]).toEqual([at, listAt])

  // The swipe of an iPhone to its app switcher, from the bottom edge.
  const browser = await page.context().newCDPSession(page)
  const bottom = page.viewportSize()!.height - 5
  await browser.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: bottom }] })
  await browser.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200, y: bottom - 5 }] })
  await browser.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
  const cover = page.getByText('Ketuk untuk lanjut')
  await expect(cover).toBeVisible()
  // The end of this swipe is the tap that takes the cover off.
  await swipe(page, { x: 200, y: 500 }, { up: 200 })
  await expect(cover).toBeHidden()
  await nothingMoved()

  await hideApp(page)
  await page.clock.setSystemTime(new Date(NOON.getTime() + 10 * 60_000))
  await showApp(page)
  await expect(lock(page)).toBeVisible()
  // Chromium makes do with the second part. WebKit needs the first one as well when everything fits, which shows a frame later.
  await expect.poll(() => guardOf(lock(page))).toEqual(GUARDED)
  for (const rules of ['', 'html { overflow: visible !important }']) {
    await addRules(page, rules)
    for (const up of [300, -600]) await swipe(page, { x: 200, y: 400 }, { up })
    await nothingMoved()
  }
  await typePin(page, '1234')
  await expect(lock(page)).toHaveCount(0)
  await nothingMoved()
})
