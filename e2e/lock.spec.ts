import type { Page } from '@playwright/test'
import { addFaceId, button, choosePin, formClosed, hideApp, leaveFor, main, onboard, setPin, showApp, spend, typeAmount, typePin } from './helpers.ts'
import { expect, test } from './test.ts'

// The PIN screen and the cover for the app switcher (FR-10.2). Sheets and dropdowns are in the
// browser's top layer, above every normal element, so they are what has to be open here.

const NOON = new Date('2026-12-30T12:00:00+07:00')
const lock = (page: Page) => page.getByRole('dialog', { name: 'Masukkan PIN' })
const note = (page: Page) => page.getByRole('textbox', { name: 'Catatan' })

/** An app with a PIN, unlocked, on Beranda. It has Rp 230.000 and one expense. */
async function openWithPin(page: Page) {
  await onboard(page, 250_000)
  await spend(page, 20_000)
  await setPin(page, '1234')
  await page.goto('/')
  await typePin(page, '1234')
  await expect(main(page)).toContainText('Rp 230.000')
}

/** Leaves a toast with "Urungkan" on the screen for 5 seconds. */
async function deleteExpense(page: Page) {
  await main(page).getByRole('button', { name: /Makan & Minum/ }).click()
  await button(page, 'Hapus').click()
  await formClosed(page)
  await expect(button(page, 'Urungkan')).toBeVisible()
}

/** The transaction sheet on its last step, with a note typed in. */
async function fillIn(page: Page) {
  await button(page, 'Tambah transaksi').click()
  await button(page, 'Makan & Minum').click()
  await typeAmount(page, 45_000)
  await page.getByRole('button', { name: /Lanjut/ }).click()
  await note(page).fill('Makan siang')
}
const openWallets = (page: Page) => page.getByRole('button', { name: /^Dompet/ }).click()

/** What is on top, all over the screen. */
const onTop = (page: Page) =>
  page.evaluate(() => {
    const found = new Set<string>()
    for (let x = 4; x < innerWidth; x += 24) for (let y = 4; y < innerHeight; y += 24) found.add(document.elementFromPoint(x, y)?.closest('#lock') ? 'lock' : 'app')
    return [...found]
  })

test('after a start with a PIN, nothing of the app is there before the unlock', async ({ page }) => {
  await openWithPin(page)
  await page.goto('/?add=expense')
  await expect(lock(page)).toBeVisible()
  expect(await onTop(page)).toEqual(['lock'])
  expect(await page.locator('#root').textContent()).toBe('')
  await expect(page.locator('dialog')).toHaveCount(1)

  await typePin(page, '1234')
  await expect(lock(page)).toHaveCount(0)
  await expect(button(page, 'Makan & Minum')).toBeVisible()
})

test('the lock is above an open sheet, dropdown and toast, and everything is still there after it', async ({ page }) => {
  await page.clock.install({ time: NOON })
  await openWithPin(page)
  await deleteExpense(page)
  await fillIn(page)
  await openWallets(page)
  const wallet = page.getByRole('option', { name: /Cash/ })
  await expect(wallet).toBeVisible()
  await expect(page.locator('button', { hasText: 'Urungkan' })).toBeVisible()

  // Ten minutes by the clock of the phone, while the page stood still: the toast is still there.
  await hideApp(page)
  await page.clock.setSystemTime(new Date(NOON.getTime() + 10 * 60_000))
  await showApp(page)
  await expect(lock(page)).toBeVisible()
  await expect(page.locator('button', { hasText: 'Urungkan' })).toBeHidden()
  expect(await onTop(page)).toEqual(['lock'])
  // All that a screen reader finds is the lock.
  const readOut = await page.locator('body').ariaSnapshot()
  expect(readOut).toContain('Masukkan PIN')
  expect(readOut).not.toMatch(/Rp|Cash|Makan|Urungkan|Beranda|Catatan/)
  // No key gets out of it.
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press('Tab')
    expect(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement?.closest('#lock'))).toBe(true)
  }
  for (let i = 0; i < 3; i++) await page.keyboard.press('Escape')
  await expect(lock(page)).toBeVisible()
  expect(await onTop(page)).toEqual(['lock'])

  await typePin(page, '1234')
  await expect(lock(page)).toHaveCount(0)
  await wallet.click()
  await expect(note(page)).toHaveValue('Makan siang')
  await button(page, 'Simpan').click()
  await formClosed(page)
  await expect(main(page)).toContainText('Rp 205.000')
})

test('a sheet that is opened while the app is locked waits for the PIN', async ({ page }) => {
  await page.clock.install({ time: NOON })
  await openWithPin(page)
  await leaveFor(page, '01:30')
  await expect(lock(page)).toBeVisible()
  await page.evaluate(() => {
    history.pushState(null, '', '/?add=expense')
    dispatchEvent(new PopStateEvent('popstate'))
  })
  await page.clock.runFor(1000)
  expect(await onTop(page)).toEqual(['lock'])
  await expect(page.locator('dialog[open]')).toHaveCount(1)
  await typePin(page, '1234')
  await button(page, 'Makan & Minum').click()
  await expect(button(page, '1')).toBeVisible()
})

test('in the app switcher there is a cover instead of the app, whatever is open', async ({ page }) => {
  await page.clock.install({ time: NOON })
  await openWithPin(page)
  // The edges of the logo are not drawn the same every time.
  await page.locator('#cover svg').evaluate((logo) => ((logo as SVGElement).style.visibility = 'hidden'))
  /** What the phone takes a picture of when another app comes to the front. */
  const picture = async () => {
    await hideApp(page)
    const taken = await page.screenshot({ animations: 'disabled' })
    await showApp(page)
    return taken
  }
  const cover = await picture()
  await expect(main(page)).toContainText('Rp 230.000')
  expect((await page.screenshot({ animations: 'disabled' })).equals(cover)).toBe(false)
  await deleteExpense(page)
  expect((await picture()).equals(cover)).toBe(true)
  await fillIn(page)
  expect((await picture()).equals(cover)).toBe(true)
  await openWallets(page)
  await expect(page.getByRole('option', { name: /Cash/ })).toBeVisible()
  expect((await picture()).equals(cover)).toBe(true)
})

test('a short visit to another app asks for nothing, and what was being typed goes on', async ({ page }) => {
  await page.clock.install({ time: NOON })
  await openWithPin(page)
  await fillIn(page)
  await note(page).press('End')
  await leaveFor(page, '00:50')
  await expect(lock(page)).toHaveCount(0)
  await expect(note(page)).toBeFocused()
  await page.keyboard.type(' di kantor')
  await expect(note(page)).toHaveValue('Makan siang di kantor')
  // Another visit counts from its own start, and a clock that was set back is no reason to stay open.
  await leaveFor(page, '00:50')
  await expect(lock(page)).toHaveCount(0)
  await hideApp(page)
  await page.clock.setSystemTime(new Date('2026-12-29T12:00:00+07:00'))
  await showApp(page)
  await expect(lock(page)).toBeVisible()
  await typePin(page, '1234')
  await expect(note(page)).toHaveValue('Makan siang di kantor')
})

test('the first PIN locks from the next time on, also in an app that was away for a while before', async ({ page }) => {
  await page.clock.install({ time: NOON })
  await onboard(page, 250_000)
  await page.goto('/lainnya/pengaturan')
  await leaveFor(page, '02:00')
  await choosePin(page, '1234')
  await expect(lock(page)).toHaveCount(0)
  await leaveFor(page, '02:00')
  await expect(lock(page)).toBeVisible()
})

test('without a PIN there is neither a cover nor a lock', async ({ page }) => {
  await page.clock.install({ time: NOON })
  await onboard(page, 250_000)
  const before = await page.screenshot({ animations: 'disabled' })
  await hideApp(page)
  expect((await page.screenshot({ animations: 'disabled' })).equals(before)).toBe(true)
  await page.clock.runFor('05:00')
  await showApp(page)
  await expect(main(page)).toContainText('Rp 250.000')
  await expect(lock(page)).toHaveCount(0)
})

test.describe('on a phone, the cover is there before the app is hidden', () => {
  /** Whether the app can be seen. */
  const covered = (page: Page) => page.getByText('Ketuk untuk lanjut').isVisible()

  test('when the window loses the focus, until it is back', async ({ page }) => {
    await openWithPin(page)
    const setFocus = (has: boolean) => page.evaluate((has) => void Object.defineProperty(document, 'hasFocus', { value: () => has, configurable: true }), has)
    await setFocus(false)
    await page.evaluate(() => void dispatchEvent(new Event('blur')))
    expect(await covered(page)).toBe(true)
    await page.waitForTimeout(1500)
    expect(await covered(page)).toBe(true)
    await setFocus(true)
    await expect.poll(() => covered(page)).toBe(false)

    // The date picker of the phone takes the focus as well, but the app is still in front.
    await fillIn(page)
    await page.getByLabel('Tanggal').focus()
    await setFocus(false)
    await page.evaluate(() => void dispatchEvent(new Event('blur')))
    expect(await covered(page)).toBe(false)
  })

  test('on an iPhone also when a swipe up from the edge takes over, until a tap that does nothing else', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
    await openWithPin(page)
    const browser = await page.context().newCDPSession(page)
    const swipe = async (y: number, end: 'touchEnd' | 'touchCancel') => {
      await browser.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y }] })
      await browser.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200, y: y - 40 }] })
      await browser.send('Input.dispatchTouchEvent', { type: end, touchPoints: [] })
    }
    const height = page.viewportSize()!.height
    await swipe(height - 5, 'touchEnd')
    await swipe(height - 300, 'touchCancel')
    expect(await covered(page)).toBe(false)
    await swipe(height - 5, 'touchCancel')
    expect(await covered(page)).toBe(true)

    // Nobody can see that there is a button here.
    const add = (await button(page, 'Tambah transaksi').boundingBox())!
    await page.touchscreen.tap(add.x + add.width / 2, add.y + add.height / 2)
    expect(await covered(page)).toBe(false)
    await expect(page.locator('dialog[open]')).toHaveCount(0)
    await page.touchscreen.tap(add.x + add.width / 2, add.y + add.height / 2)
    await expect(button(page, 'Makan & Minum')).toBeVisible()
  })
})

test('Face ID opens the app where it was left', async ({ page }) => {
  await page.clock.install({ time: NOON })
  const face = await addFaceId(page)
  await openWithPin(page)
  await page.goto('/lainnya/pengaturan')
  await typePin(page, '1234')
  await page.getByRole('checkbox', { name: /Face ID/ }).click()
  await expect(page.getByText('Face ID / sidik jari aktif')).toBeVisible()
  await button(page, 'Kembali').click()
  await page.getByRole('link', { name: 'Beranda' }).click()
  await fillIn(page)
  await face.recognises(false)
  await leaveFor(page, '02:00')
  await expect(lock(page)).toBeVisible()
  await face.recognises(true)
  await button(page, 'Buka dengan Face ID / sidik jari').click()
  await expect(lock(page)).toHaveCount(0)
  await expect(note(page)).toHaveValue('Makan siang')

  // It is asked for by itself as soon as the lock is there.
  await leaveFor(page, '02:00')
  await expect(note(page)).toBeVisible()
  await expect(note(page)).toHaveValue('Makan siang')
})
