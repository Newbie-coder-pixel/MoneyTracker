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
  await page.getByRole('button', { name: /Kunci dengan PIN/ }).click()
  await typePin(page, pin)
  await expect(page.getByText('Ulangi PIN baru')).toBeVisible()
  await typePin(page, pin)
  await expect(page.getByText('PIN disimpan')).toBeVisible()
}

/** Saves an expense in "Makan & Minum" from the first wallet, dated today unless said otherwise. */
export async function spend(page: Page, amount: number, date?: string) {
  await page.goto('/?add=expense')
  await button(page, 'Makan & Minum').click()
  await typeAmount(page, amount)
  await page.getByRole('button', { name: /Lanjut/ }).click()
  if (date) await page.getByRole('dialog').locator('input[type="date"]').fill(date)
  await page.getByRole('button', { name: /Simpan/ }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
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
 */
export async function addShareMenu(page: Page) {
  const menu = { ends: '', opened: [] as { fields: string[]; name: string; type: string; text: string }[] }
  await page.exposeFunction('openShareMenu', (shared: (typeof menu.opened)[number]) => {
    menu.opened.push(shared)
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
