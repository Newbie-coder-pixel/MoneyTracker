import { setTimeout as wait } from 'node:timers/promises'
import { expect, type Locator, type Page } from '@playwright/test'

/** No share menu from here on, whatever the browser: some have one and others don't, and a test can't operate it. */
export const withoutShareMenu = (page: Page) => page.addInitScript(() => ['share', 'canShare'].forEach((name) => Reflect.deleteProperty(Navigator.prototype, name)))

/**
 * Runs onboarding with one cash wallet holding `cash` Rupiah and lands on Beranda. A backup ends at
 * "Unduh" there, unless the test brings a share menu of its own (`addShareMenu`).
 */
export async function onboard(page: Page, cash: number) {
  await withoutShareMenu(page)
  await page.goto('/')
  await firstScreens(page, cash)
}

/** The same from its first screen, which is on the page already. */
export async function firstScreens(page: Page, cash: number) {
  await page.getByRole('button', { name: /Mulai/ }).click()
  // Calendar months keep the other specs independent of today's date.
  await page.getByRole('radio', { name: /Tidak tentu/ }).click()
  await page.getByRole('button', { name: /Lanjut ke dompet/ }).click()
  await page.locator('input[inputmode="numeric"]').first().fill(String(cash))
  await page.getByLabel('Tambah E-wallet').uncheck()
  await page.getByLabel('Tambah Rekening bank').uncheck()
  await page.getByRole('button', { name: /Lanjut ke pengingat/ }).click()
  await page.getByRole('button', { name: /Lewati/ }).click()
  await expect(page.getByText('Transaksi terakhir')).toBeVisible()
}

export const main = (page: Page) => page.getByRole('main')
/** The furthest right that anything on the page reaches: the width of the screen, unless something sticks out. */
export const reach = (page: Page) => main(page).evaluate((el) => Math.ceil(Math.max(document.documentElement.scrollWidth, ...[...el.querySelectorAll('*')].map((child) => child.getBoundingClientRect().right))))
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

/** Types an amount on the sheet's keypad. */
export async function typeAmount(page: Page, amount: number) {
  for (const digit of String(amount)) await button(page, digit).click()
}

export async function typePin(page: Page, pin: string) {
  for (const digit of pin) await button(page, digit).click()
  await button(page, 'OK').click()
}

/** Locks the app with a PIN; ends in Pengaturan. */
export async function setPin(page: Page, pin: string) {
  await page.goto('/lainnya/pengaturan')
  await choosePin(page, pin)
}

/** The same in Pengaturan, which is on the page already. */
export async function choosePin(page: Page, pin: string) {
  await page.getByRole('button', { name: /Kunci dengan PIN/ }).click()
  await typePin(page, pin)
  await expect(page.getByText('Ulangi PIN baru')).toBeVisible()
  await typePin(page, pin)
  await expect(page.getByText('PIN disimpan')).toBeVisible()
}

/**
 * A finger that goes this far over the glass and stops there. Touch by touch, because Chromium's own
 * gesture for it (`Input.synthesizeScrollGesture`) does nothing on Linux, where GitHub runs the tests.
 */
export async function swipe(page: Page, from: { x: number; y: number }, { up = 0, left = 0 }) {
  const browser = await page.context().newCDPSession(page)
  const start = Date.now()
  /** Each touch says itself when it was. A busy computer passes them on late, and the rest at the end would then be too short. */
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', after: number, part = 1) =>
    browser.send('Input.dispatchTouchEvent', {
      type,
      timestamp: (start + after) / 1000,
      touchPoints: type === 'touchEnd' ? [] : [{ x: from.x - left * part, y: from.y - up * part }],
    })
  await touch('touchStart', 0, 0)
  for (let step = 1; step <= 10; step++) {
    await wait(16)
    await touch('touchMove', step * 16, step / 10)
  }
  // It rests before it goes up, or the page would glide on.
  await wait(150)
  await touch('touchMove', 310)
  await touch('touchEnd', 310)
  await browser.detach()
}

/** Another app comes to the front, as after a swipe up on a phone. */
export const hideApp = (page: Page) =>
  page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
/** And the app is back. */
export const showApp = (page: Page) =>
  page.evaluate(() => {
    Reflect.deleteProperty(document, 'visibilityState')
    document.dispatchEvent(new Event('visibilitychange'))
  })
/** The user is in another app for this long. The test has to have the clock. */
export async function leaveFor(page: Page, time: string) {
  await hideApp(page)
  await page.clock.runFor(time)
  await showApp(page)
}

/**
 * How long the processor is busy with the page from now on, in seconds. The clock would count what else
 * the computer is doing as well, and a busy one would fail a test although nothing is wrong.
 */
export async function watchProcessor(page: Page) {
  const browser = await page.context().newCDPSession(page)
  await browser.send('Performance.enable', { timeDomain: 'threadTicks' })
  return {
    busy: async () => (await browser.send('Performance.getMetrics')).metrics.find(({ name }) => name === 'TaskDuration')!.value,
    stop: () => browser.detach(),
  }
}

/** Gives the phone a Face ID, which recognises its owner until told otherwise. */
export async function addFaceId(page: Page) {
  const browser = await page.context().newCDPSession(page)
  await browser.send('WebAuthn.enable')
  const { authenticatorId } = await browser.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  })
  return { recognises: (isUserVerified: boolean) => browser.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified }) }
}

/**
 * Waits until a saved form is gone. It has the same words as the screen below it, and closes a moment
 * after that screen has the new amounts, so what is looked for or tapped too soon may be in the form.
 */
export const formClosed = (page: Page) => expect(page.getByRole('dialog')).toHaveCount(0)

/** From the grid of categories to a saved transaction with this note, dated today unless said otherwise. */
export async function record(page: Page, category: string, amount: number, note: string, date?: string) {
  await button(page, category).click()
  await typeAmount(page, amount)
  await page.getByRole('button', { name: /Lanjut/ }).click()
  if (date) await page.getByRole('dialog').locator('input[type="date"]').fill(date)
  await page.getByRole('textbox', { name: 'Catatan' }).fill(note)
  await page.getByRole('button', { name: /Simpan/ }).click()
  await formClosed(page)
}

/** Saves the expense "Makan siang" in "Makan & Minum" from the first wallet, dated today unless said otherwise. */
export async function spend(page: Page, amount: number, date?: string) {
  await page.goto('/?add=expense')
  await record(page, 'Makan & Minum', amount, 'Makan siang', date)
}

/** Adds a bank wallet and ends on its page; returns that page's address. */
export async function addWallet(page: Page, name: string, balance: number): Promise<string> {
  await page.goto('/lainnya/dompet/baru')
  await page.getByRole('button', { name: 'Bank', exact: true }).click()
  await page.getByPlaceholder('Misal: GoPay, BCA').fill(name)
  await page.locator('input[inputmode="numeric"]').first().fill(String(balance))
  await page.getByRole('button', { name: 'Simpan' }).click()
  await expect(page.getByRole('heading', { name })).toBeVisible()
  return page.url()
}

/** Types a password instead of using the generated one, says it is saved and makes the file. */
export async function typePassword(page: Page, password: string) {
  await button(page, 'Ketik password sendiri').click()
  await page.getByLabel('Password (minimal 8 karakter)').fill(password)
  await page.getByLabel('Password sudah saya simpan').check()
  await button(page, 'Buat file dengan password').click()
}

/** A real paste over whatever is in the field. The test has to allow the clipboard. */
export async function paste(field: Locator, text: string) {
  await field.page().evaluate((copied) => navigator.clipboard.writeText(copied), text)
  await field.selectText()
  await field.press('ControlOrMeta+v')
}

/** Makes a backup file on the open backup screen, with this password or without one. */
export async function makeFile(page: Page, password?: string) {
  await page.getByRole('button', { name: /Backup sekarang/ }).click()
  if (password === undefined) return button(page, 'Tanpa password').click()
  await typePassword(page, password)
}

/** Taps a button that downloads something, and returns where the file went. */
export async function download(page: Page, name: string): Promise<string> {
  const started = page.waitForEvent('download')
  await button(page, name).click()
  return (await started).path()
}

/** Makes a backup and downloads it; returns where the file went. */
export async function backUp(page: Page, password?: string): Promise<string> {
  await page.goto('/lainnya/backup')
  await makeFile(page, password)
  return download(page, 'Unduh')
}

/**
 * Gives the browser a share menu like a phone's: it says yes to any file, only opens right after
 * a tap, and ends the way the test wants, with '' for a file that was shared or else with an error.
 * It stays open until `closed`.
 */
export async function addShareMenu(page: Page, closed?: Promise<void>) {
  const menu = { ends: '', opened: [] as { fields: string[]; name: string; type: string; text: string }[] }
  await page.exposeFunction('openShareMenu', async (shared: (typeof menu.opened)[number]) => {
    menu.opened.push(shared)
    await closed
    return menu.ends
  })
  await page.addInitScript(() => {
    const share = async (data: { files: File[] }) => {
      if (!navigator.userActivation.isActive) throw new DOMException('Not during a tap', 'NotAllowedError')
      const [file] = data.files
      const { openShareMenu } = window as unknown as { openShareMenu: (shared: object) => Promise<string> }
      const error = await openShareMenu({ fields: Object.keys(data), name: file.name, type: file.type, text: await file.text() })
      if (error) throw new DOMException('Ended by the test', error)
    }
    Object.defineProperties(navigator, { canShare: { value: () => true }, share: { value: share } })
  })
  return menu
}

export const pickFile = (page: Page, file: Parameters<ReturnType<Page['locator']>['setInputFiles']>[0]) => page.getByLabel('Pilih file backup').setInputFiles(file)

/** "Hapus semua data"; `versions` is the answer to whether the earlier versions go too. */
export async function deleteAll(page: Page, versions: string) {
  await page.goto('/lainnya/pengaturan')
  await deleteAllHere(page, versions)
}

/** The same on Pengaturan, when it is open already. */
export async function deleteAllHere(page: Page, versions: string) {
  await button(page, 'Hapus semua data').click()
  await page.getByRole('radio', { name: versions }).click()
  await page.getByLabel(/untuk konfirmasi/).fill('HAPUS')
  await button(page, 'Hapus semua').click()
  await expect(page.getByRole('button', { name: /Mulai/ })).toBeVisible()
}

export type Data = Record<string, Record<string, unknown>[]>

/** Puts rows in the database of an app that is in use, past every check. */
export const putRows = (page: Page, data: Data) =>
  page.evaluate(async (tables) => {
    const database = await new Promise<IDBDatabase>((resolve) => {
      const open = indexedDB.open('money-tracker')
      open.onsuccess = () => resolve(open.result)
    })
    const writing = database.transaction(Object.keys(tables), 'readwrite')
    for (const [table, rows] of Object.entries(tables)) for (const row of rows) writing.objectStore(table).put(row)
    await new Promise((resolve) => (writing.oncomplete = resolve))
    database.close()
  }, data)

/** Every row of every table, without the one setting that says which earlier version is the last. */
export const allData = (page: Page) =>
  page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve) => {
      const open = indexedDB.open('money-tracker')
      open.onsuccess = () => resolve(open.result)
    })
    const rows = (table: string) =>
      new Promise<{ key?: string }[]>((resolve) => {
        const all = database.transaction(table).objectStore(table).getAll()
        all.onsuccess = () => resolve(all.result)
      })
    const data: Record<string, unknown[]> = {}
    for (const table of database.objectStoreNames) data[table] = (await rows(table)).filter((row) => row.key !== 'lastSnapshotId')
    database.close()
    return data
  })
