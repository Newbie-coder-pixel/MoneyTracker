import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { addWallet, backUp, button, deleteAll, download, main, makeFile, onboard, pickFile, spend } from './helpers.ts'

const PASSWORD = 'kopi café 77'
const WRONG = 'Password salah, atau filenya rusak. Data di HP ini tidak diubah.'

const json = (content: object) => ({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(content)) })
const never = (page: Page) => page.getByText('Belum pernah backup.')
const password = (page: Page) => page.getByLabel('Password file backup')
/** Counts what is downloaded from here on. */
function downloads(page: Page) {
  const names: string[] = []
  page.on('download', (file) => names.push(file.suggestedFilename()))
  return names
}

async function openFile(page: Page, typed: string) {
  await password(page).fill(typed)
  await button(page, 'Buka file').click()
}

/** Every row of every table, without the one setting that says which earlier version is the last. */
const allData = (page: Page) =>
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

/**
 * Gives the browser a share menu like a phone's: it says yes to any file, only opens right after
 * a tap, and ends the way the test wants, with '' for a file that was shared or else with an error.
 */
async function addShareMenu(page: Page) {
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

test('a damaged backup is rejected before anything is restored', async ({ page }) => {
  await onboard(page, 250_000)
  await page.goto('/lainnya/backup')
  const broken = {
    app: 'money-tracker',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    data: {
      wallets: [{ id: 'w', name: 'X', type: 'cash', initialBalance: 0, initialDate: '2026-01-01' }],
      categories: [],
      transactions: [{ id: 't', type: 'expense', amount: '20000', walletId: 'w', date: '2026-10-01', time: '10:00', note: '' }],
      budgets: [],
      recurring: [],
      recurringOccurrences: [],
      reminders: [],
      settings: [],
    },
  }
  await pickFile(page, json(broken))
  await expect(page.getByText('transaksi baris 1 tidak valid (nominal)')).toBeVisible()

  await page.goto('/')
  await expect(page.getByText('Rp 250.000').first()).toBeVisible()
})

test('a protected backup gives identical data back after everything was deleted', async ({ page }) => {
  await onboard(page, 250_000)
  await addWallet(page, 'BCA', 1_000_000)
  await spend(page, 20_000)
  const file = await backUp(page, PASSWORD)
  await button(page, 'Sudah tersimpan').click()
  await expect(page.getByText('Terakhir:')).toBeVisible()
  const before = await allData(page)
  expect(before.transactions).toHaveLength(1)

  // Whoever has the file can't read what is in it.
  const text = await readFile(file, 'utf8')
  expect(Object.keys(JSON.parse(text)).sort()).toEqual(['app', 'content', 'iterations', 'iv', 'protected', 'salt'])
  for (const secret of ['BCA', 'Cash', '250000', '20000', 'exportedAt']) expect(text).not.toContain(secret)

  await deleteAll(page, 'Ya, hapus semuanya')
  await button(page, 'Pulihkan data').click()
  await pickFile(page, file)
  await expect(page.getByText('dilindungi password.')).toBeVisible()
  await expect(button(page, 'Ganti data dengan backup')).toHaveCount(0)
  await openFile(page, PASSWORD)
  await expect(main(page)).toContainText('CashRp 230.000')
  await button(page, 'Ganti data dengan backup').click()
  await expect(page.getByText('Data berhasil dipulihkan')).toBeVisible()
  await expect(main(page)).toContainText('Saldo totalRp 1.230.000')
  expect(await allData(page)).toEqual(before)
})

test('a wrong password or a changed file changes nothing', async ({ page }) => {
  await onboard(page, 250_000)
  const file = await backUp(page, PASSWORD)
  await spend(page, 20_000)
  const before = await allData(page)

  await page.goto('/lainnya/backup')
  await pickFile(page, file)
  for (const wrong of ['kopi cafe 77', `${PASSWORD} `]) {
    await openFile(page, wrong)
    await expect(page.getByText(WRONG)).toBeVisible()
    await expect(button(page, 'Ganti data dengan backup')).toHaveCount(0)
  }
  // The same file still opens with the right one, here with the accent typed as a character of its own.
  await openFile(page, PASSWORD.normalize('NFD'))
  await expect(page.getByText(WRONG)).toHaveCount(0)
  await expect(button(page, 'Ganti data dengan backup')).toBeVisible()

  const made = JSON.parse(await readFile(file, 'utf8')) as { content: string }
  const at = 100
  const changed = { ...made, content: made.content.slice(0, at) + (made.content[at] === 'A' ? 'B' : 'A') + made.content.slice(at + 1) }
  await pickFile(page, json(changed))
  await openFile(page, PASSWORD)
  await expect(page.getByText(WRONG)).toBeVisible()
  await expect(button(page, 'Ganti data dengan backup')).toHaveCount(0)

  // A file that asks for far too much work isn't even tried.
  await pickFile(page, json({ ...made, iterations: 4_000_000_000 }))
  await expect(page.getByText('File backup ini rusak, jadi tidak bisa dibuka.')).toBeVisible()
  await expect(password(page)).toHaveCount(0)
  expect(await allData(page)).toEqual(before)
})

test('the password fields are the kind a password manager knows, and can be shown', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-30T21:50:30+07:00') })
  await onboard(page, 250_000)
  await page.goto('/lainnya/backup')
  await page.getByRole('button', { name: /Backup sekarang/ }).click()
  const [first, again] = [page.getByLabel('Password (minimal 8 karakter)'), page.getByLabel('Ulangi password')]
  for (const field of [first, again]) {
    await expect(field).toHaveAttribute('type', 'password')
    await expect(field).toHaveAttribute('autocomplete', 'new-password')
  }
  // Every file is its own entry there, also the second one of a day: otherwise the new password takes the place of the old one.
  const account = page.locator('input[autocomplete="username"]')
  await expect(account).toHaveValue(/^Backup 2026-12-30 215\d$/)
  const moment = (await account.inputValue()).replace('Backup ', '')
  await page.getByRole('button', { name: 'Tampilkan password' }).first().click()
  for (const field of [first, again]) await expect(field).toHaveAttribute('type', 'text')

  // Nothing is made from a password that is too short or typed differently the second time.
  await first.fill('1234567')
  await again.fill('1234567')
  await button(page, 'Buat file dengan password').click()
  await expect(page.getByText('Password minimal 8 karakter.')).toBeVisible()
  await first.fill(PASSWORD)
  await again.fill(`${PASSWORD} `)
  await again.press('Enter')
  await expect(page.getByText('Kedua password tidak sama.')).toBeVisible()
  // It is the moment in the name of the file as well, however long the password took.
  await page.clock.runFor('15:00')
  await again.fill(PASSWORD)
  await again.press('Enter')
  await expect(page.getByText(`Dibuat 30 Des 2026, ${moment.slice(-4, -2)}.${moment.slice(-2)} • dengan password`)).toBeVisible()
  const started = page.waitForEvent('download')
  await button(page, 'Unduh').click()
  const file = await started
  expect(file.suggestedFilename()).toBe(`money-tracker-backup-${moment}.json`)
  await button(page, 'Batal').click()
  await expect(button(page, 'Sudah tersimpan')).toHaveCount(0)

  // The name of the file says which password it needs, also to the password manager.
  const [name, buffer] = [file.suggestedFilename(), await readFile(await file.path())]
  await pickFile(page, { name, mimeType: 'application/json', buffer })
  await expect(page.getByText(`${name} dilindungi password.`)).toBeVisible()
  await expect(account).toHaveValue(`Backup ${moment}`)
  await expect(password(page)).toHaveAttribute('type', 'password')
  await expect(password(page)).toHaveAttribute('autocomplete', 'current-password')
  await page.getByRole('button', { name: 'Tampilkan password' }).click()
  await expect(password(page)).toHaveAttribute('type', 'text')
})

test('a second file of the same minute has a name and a password entry of its own', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-30T21:49:00+07:00') })
  const downloaded = downloads(page)
  await onboard(page, 250_000)
  await page.goto('/lainnya/backup')
  const accounts: string[] = []
  for (const second of [10, 40]) {
    await page.clock.setSystemTime(new Date(`2026-12-30T21:50:${second}+07:00`))
    await page.getByRole('button', { name: /Backup sekarang/ }).click()
    accounts.push(await page.locator('input[autocomplete="username"]').inputValue())
    await button(page, 'Tanpa password').click()
    await download(page, 'Unduh')
    await button(page, 'Sudah tersimpan').click()
    await expect(button(page, 'Sudah tersimpan')).toHaveCount(0)
  }
  // Otherwise the password of the second would replace the one that the first still needs.
  expect(downloaded).toEqual(['money-tracker-backup-2026-12-30 2150.json', expect.stringMatching(/^money-tracker-backup-2026-12-30 21504\d\.json$/)])
  expect(downloaded).toEqual(accounts.map((account) => `money-tracker-backup-${account.replace('Backup ', '')}.json`))
})

test('closing the share menu does nothing, and the same file can be shared after all', async ({ page }) => {
  const menu = await addShareMenu(page)
  const downloaded = downloads(page)
  await onboard(page, 250_000)
  await page.goto('/lainnya/backup')
  await makeFile(page, PASSWORD)

  menu.ends = 'AbortError'
  await button(page, 'Bagikan').click()
  await expect.poll(() => menu.opened.length).toBe(1)
  await expect(button(page, 'Bagikan')).not.toHaveAttribute('aria-busy')
  await expect(never(page)).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByRole('status')).toHaveCount(0)

  menu.ends = ''
  await button(page, 'Bagikan').click()
  await expect(page.getByText('File backup sudah dibagikan.')).toBeVisible()
  await expect(page.getByText('Terakhir:')).toBeVisible()
  await expect(page.getByRole('button', { name: /Backup sekarang/ })).toBeVisible()
  expect(menu.opened).toHaveLength(2)
  expect(menu.opened[1]).toEqual(menu.opened[0])
  expect(menu.opened[0]).toMatchObject({ fields: ['files'], name: expect.stringMatching(/^money-tracker-backup-.*\.json$/), type: 'application/json' })
  expect(downloaded).toEqual([])
})

test('a browser that refuses to share the file downloads it, which counts once it is confirmed', async ({ page }) => {
  const menu = await addShareMenu(page)
  const downloaded = downloads(page)
  await onboard(page, 250_000)
  await page.goto('/lainnya/backup')
  await makeFile(page)
  await expect(page.getByText('siapa pun yang memegangnya bisa membaca semua transaksimu')).toBeVisible()

  menu.ends = 'NotAllowedError'
  const file = await download(page, 'Bagikan')
  expect(await readFile(file, 'utf8')).toBe(menu.opened[0].text)
  await expect(page.getByText('Browser ini tidak mau membagikan file .json, jadi filenya diunduh.')).toBeVisible()
  await expect(never(page)).toBeVisible()
  await button(page, 'Sudah tersimpan').click()
  await expect(page.getByText('Terakhir:')).toBeVisible()
  expect(downloaded).toHaveLength(1)
})

test('the reminder comes after more than 7 days and stays until the download is confirmed', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-01T10:00:00+07:00') })
  await onboard(page, 250_000)
  await spend(page, 20_000)
  const reminder = page.getByText('Data belum pernah di-backup')
  /** Picks the phone up, with the app open on it, at noon of this day in December. */
  const pickUpOn = async (day: string) => {
    await expect(main(page)).toContainText('Saldo totalRp 230.000')
    await page.clock.setSystemTime(new Date(`2026-12-${day}T12:00:00+07:00`))
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  }
  await pickUpOn('09')
  await expect(reminder).toBeVisible()
  // The day before it was not there yet. That way round, because a card that comes too early would come after a look at the page.
  await pickUpOn('08')
  await expect(reminder).toHaveCount(0)
  await pickUpOn('09')
  await expect(reminder).toBeVisible()

  // Downloaded, but nobody said it is saved.
  await page.getByRole('link', { name: 'Backup sekarang' }).click()
  await makeFile(page, PASSWORD)
  await download(page, 'Unduh')
  await expect(never(page)).toBeVisible()
  await page.goto('/')
  await expect(reminder).toBeVisible()

  // The app was started again, as after the PIN lock or a visit to the downloads: it can still be confirmed.
  await page.getByRole('link', { name: 'Backup sekarang' }).click()
  await expect(page.getByText('File backup dari 9 Des 2026')).toBeVisible()
  await button(page, 'Sudah tersimpan').click()
  await expect(page.getByText('Terakhir: 9 Des 2026')).toBeVisible()
  await expect(button(page, 'Sudah tersimpan')).toHaveCount(0)
  // From here on it counts from this backup, which was made just after noon.
  await page.goto('/')
  await pickUpOn('18')
  await expect(page.getByText('Backup terakhir 8 hari lalu')).toBeVisible()
  await pickUpOn('17')
  await expect(page.getByText('Backup terakhir')).toHaveCount(0)
})

test('a file that is older than the data says so and can be made again', async ({ page, context }) => {
  await onboard(page, 250_000)
  await page.goto('/lainnya/backup')
  await makeFile(page, PASSWORD)
  await expect(button(page, 'Unduh')).toBeVisible()
  const older = page.getByText('Datamu berubah setelah file ini dibuat')
  await expect(older).toHaveCount(0)

  // Something is recorded while the file waits, here in another tab.
  const other = await context.newPage()
  await spend(other, 20_000)
  await expect(older).toBeVisible()
  await button(page, 'Buat file baru').click()
  await page.getByLabel('Password (minimal 8 karakter)').fill(PASSWORD)
  await page.getByLabel('Ulangi password').fill(PASSWORD)
  await button(page, 'Buat file dengan password').click()
  const file = await download(page, 'Unduh')
  await expect(older).toHaveCount(0)

  await pickFile(page, file)
  await openFile(page, PASSWORD)
  await expect(page.getByRole('heading', { name: 'Setelahnya', exact: true }).locator('..')).toContainText('Rp 230.0001 transaksi')
})
