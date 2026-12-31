import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { addShareMenu, addWallet, allData, backUp, button, deleteAll, download, main, makeFile, onboard, pickFile, setPin, spend, typePassword, typePin } from './helpers.ts'

const PASSWORD = 'kopi café 77'
const WRONG = 'Password salah, atau filenya rusak. Data di HP ini tidak diubah.'

const json = (content: object) => ({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(content)) })
const never = (page: Page) => page.getByText('Belum pernah backup.')
const password = (page: Page) => page.getByLabel('Password file backup')
const saved = (page: Page) => page.getByLabel('Password sudah saya simpan')
/** What a password manager keeps the password of a file under. */
const account = (page: Page) => page.locator('input[autocomplete="username"]')
const eye = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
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
  expect(Object.keys(JSON.parse(text)).sort()).toEqual(['app', 'content', 'iterations', 'iv', 'note', 'protected', 'salt'])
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

test('making a file has no password field that a phone could fill in, and the eye always works', async ({ page }) => {
  await onboard(page, 250_000)
  await page.goto('/lainnya/backup')
  await page.getByRole('button', { name: /Backup sekarang/ }).click()
  const fields = [page.getByLabel('Password (minimal 8 karakter)'), page.getByLabel('Ulangi password')]
  const nothingToFillIn = () => expect(page.locator('input[type="password"], input[autocomplete="username"], input[autocomplete$="password"]')).toHaveCount(0)
  await nothingToFillIn()
  for (const [i, field] of fields.entries()) {
    await field.fill(`${PASSWORD}${i}`)
    for (const [name, value] of [['type', 'text'], ['autocomplete', 'off'], ['autocapitalize', 'none'], ['autocorrect', 'off'], ['spellcheck', 'false'], ['writingsuggestions', 'false']]) await expect(field).toHaveAttribute(name, value)
    // An iPhone puts its text replacements in plain text, but not in the password field where this has to be typed again.
    const taken = await field.evaluate((el) => ['insertText', 'insertFromPaste', 'insertReplacementText'].map((inputType) => el.dispatchEvent(new InputEvent('beforeinput', { inputType, cancelable: true, bubbles: true }))))
    expect(taken).toEqual([true, true, false])
  }
  const all = async (security: string) => {
    for (const [i, field] of fields.entries()) {
      await expect(field).toHaveCSS('-webkit-text-security', security)
      await expect(field).toHaveValue(`${PASSWORD}${i}`)
    }
    await nothingToFillIn()
  }
  await all('disc')
  for (let times = 0; times < 2; times++) {
    await eye(page, 'Tampilkan password').first().click()
    await all('none')
    await eye(page, 'Sembunyikan password').last().click()
    await all('disc')
  }

  // The file is ready, and trying it is no password field either.
  await typePassword(page, PASSWORD)
  await button(page, 'Coba buka file ini').click()
  await expect(page.getByLabel('Ketik password-nya lagi')).toHaveCSS('-webkit-text-security', 'disc')
  await nothingToFillIn()
})

test('a browser that cannot hide text shows the password', async ({ page }) => {
  await page.addInitScript(() => {
    CSS.supports = () => false
  })
  await onboard(page, 250_000)
  await page.goto('/lainnya/backup')
  await page.getByRole('button', { name: /Backup sekarang/ }).click()
  for (const label of ['Password (minimal 8 karakter)', 'Ulangi password']) await expect(page.getByLabel(label)).toHaveCSS('-webkit-text-security', 'none')
  await expect(page.locator('input[type="password"]')).toHaveCount(0)
  await expect(eye(page, 'Tampilkan password')).toHaveCount(0)
  await expect(eye(page, 'Sembunyikan password')).toHaveCount(0)
})

test('a password has to be saved before the file is made, and again after every change', async ({ page }) => {
  await onboard(page, 250_000)
  await page.goto('/lainnya/backup')
  await page.getByRole('button', { name: /Backup sekarang/ }).click()
  const [first, again, make] = [page.getByLabel('Password (minimal 8 karakter)'), page.getByLabel('Ulangi password'), button(page, 'Buat file dengan password')]
  /** The file can't be made until the box is ticked, and from then on it can. */
  const confirm = async () => {
    await expect(saved(page)).not.toBeChecked()
    await expect(make).toBeDisabled()
    await saved(page).check()
    await expect(make).toBeEnabled()
  }
  await confirm()
  await first.fill('1234567')
  await confirm()
  await again.fill('1234567')
  await confirm()

  // Nothing is made from a password that is too short or typed differently the second time.
  await make.click()
  await expect(page.getByText('Password minimal 8 karakter.')).toBeVisible()
  await first.fill(PASSWORD)
  await again.fill(`${PASSWORD} `)
  await expect(page.getByText('Password minimal 8 karakter.')).toHaveCount(0)
  await confirm()
  await again.press('Enter')
  await expect(page.getByText('Kedua password tidak sama.')).toBeVisible()

  // The same for a generated one, for another one, and on the way back.
  await button(page, 'Buat password kuat').click()
  await expect(first).toHaveCount(0)
  await confirm()
  await button(page, 'Buat yang lain').click()
  await confirm()
  await button(page, 'Ketik password sendiri').click()
  await confirm()

  // Without a password there is nothing to save.
  await saved(page).uncheck()
  await button(page, 'Tanpa password').click()
  await expect(button(page, 'Unduh')).toBeVisible()
})

test('a generated password is shown in full, can be copied, opens the file and is stored nowhere', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await onboard(page, 250_000)
  await page.goto('/lainnya/backup')
  await page.getByRole('button', { name: /Backup sekarang/ }).click()
  await button(page, 'Buat password kuat').click()
  const shown = page.getByLabel('Password untuk file ini')
  const older = await shown.innerText()
  await button(page, 'Buat yang lain').click()
  await expect(shown).not.toHaveText(older)
  const made = await shown.innerText()
  expect(made).toMatch(/^([a-z]{4}-){5}[a-z]{4}$/)
  await button(page, 'Salin').click()
  await expect(page.getByText('Password disalin')).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(made)

  await saved(page).check()
  await button(page, 'Buat file dengan password').click()
  // Before it is shared, the screen says what the file itself says as well.
  await expect(page.getByText('Backup ini terkunci dengan password. Di WhatsApp atau editor teks isinya hanya terlihat acak. Buka di Money Tracker, di bagian Pulihkan.')).toBeVisible()
  await expect(page.getByText(made)).toHaveCount(0)

  // Trying the file changes nothing.
  const before = await allData(page)
  await button(page, 'Coba buka file ini').click()
  const again = page.getByLabel('Ketik password-nya lagi')
  await again.fill(older)
  await button(page, 'Coba buka').click()
  await expect(page.getByText('File ini tidak terbuka dengan password itu.')).toBeVisible()
  await again.fill(made)
  await expect(page.getByText('File ini tidak terbuka dengan password itu.')).toHaveCount(0)
  await again.press('Enter')
  await expect(page.getByText('Berhasil. File ini terbuka dengan password itu.')).toBeVisible()
  expect(await allData(page)).toEqual(before)

  const file = await download(page, 'Unduh')
  const text = await readFile(file, 'utf8')
  expect(text.split('\n').slice(0, 4).join('\n')).toContain('Backup ini terkunci dengan password. Buka di Money Tracker, di bagian Pulihkan.')
  expect(text).not.toContain(made)
  await button(page, 'Sudah tersimpan').click()
  await expect(page.getByText('Terakhir:')).toBeVisible()
  expect(JSON.stringify([await allData(page), await page.evaluate(() => ({ ...localStorage, ...sessionStorage }))])).not.toContain(made)

  await pickFile(page, file)
  await openFile(page, made)
  await expect(button(page, 'Ganti data dengan backup')).toBeVisible()
})

test('saving a generated password takes longer than the lock allows: the same one is there on the way back', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-30T21:50:00+07:00') })
  await onboard(page, 250_000)
  await setPin(page, '4321')

  const generate = async () => {
    await page.getByRole('button', { name: /Backup sekarang/ }).click()
    await button(page, 'Buat password kuat').click()
    return page.getByLabel('Password untuk file ini').innerText()
  }
  await page.goto('/lainnya/backup')
  await typePin(page, '4321')
  const made = await generate()
  await saved(page).check()

  // Two minutes in the app where the password is saved.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.clock.runFor('02:00')
  await page.evaluate(() => {
    Reflect.deleteProperty(document, 'visibilityState')
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(page.getByRole('button', { name: /Backup sekarang/ })).toHaveCount(0)
  await typePin(page, '4321')
  expect(await generate()).toBe(made)
  await expect(saved(page)).not.toBeChecked()

  // Once a file with it has left the phone, the next file gets another one.
  await saved(page).check()
  await button(page, 'Buat file dengan password').click()
  await download(page, 'Unduh')
  await button(page, 'Sudah tersimpan').click()
  await expect(button(page, 'Sudah tersimpan')).toHaveCount(0)
  expect(await generate()).not.toBe(made)
})

test('a locked file of the version before, without the note in it, still opens', async ({ page }) => {
  await onboard(page, 100_000)
  await page.goto('/lainnya/backup')
  await pickFile(page, 'e2e/fixtures/backup-2026-12-31-locked.json')
  // A password manager has it under the date and time in the name of the file.
  await expect(page.getByText('backup-2026-12-31-locked.json dilindungi password.')).toBeVisible()
  await openFile(page, 'kucing oren 78')
  await expect(page.getByText(WRONG)).toBeVisible()
  await openFile(page, 'kucing oren 77')
  await expect(page.getByRole('heading', { name: 'Setelahnya', exact: true }).locator('..')).toContainText('Rp 230.0001 transaksi')
})

test('restoring has a real password field with an entry of its own for every file, and the eye works there too', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-30T21:49:00+07:00') })
  await onboard(page, 250_000)
  await page.goto('/lainnya/backup')
  const files: { name: string; account: string }[] = []
  for (const second of [10, 40]) {
    await page.clock.setSystemTime(new Date(`2026-12-30T21:50:${second}+07:00`))
    await page.getByRole('button', { name: /Backup sekarang/ }).click()
    // The name is of the moment the data was read, however long the password took.
    await page.clock.runFor(second === 40 ? '15:00' : '00:01')
    await typePassword(page, PASSWORD)
    const started = page.waitForEvent('download')
    await button(page, 'Unduh').click()
    const file = await started
    await button(page, 'Sudah tersimpan').click()
    await expect(button(page, 'Sudah tersimpan')).toHaveCount(0)
    const name = file.suggestedFilename()
    await pickFile(page, { name, mimeType: 'application/json', buffer: await readFile(await file.path()) })
    await expect(page.getByText(`${name} dilindungi password.`)).toBeVisible()
    files.push({ name, account: await account(page).inputValue() })
  }
  // Two files of the same minute: the seconds keep the second one from taking the place of the first.
  expect(files[0]).toEqual({ name: 'money-tracker-backup-2026-12-30 2150.json', account: 'Backup 2026-12-30 2150' })
  expect(files[1].name).toMatch(/^money-tracker-backup-2026-12-30 21504\d\.json$/)
  expect(files[1].name).toBe(`money-tracker-backup-${files[1].account.replace('Backup ', '')}.json`)

  // A field that a phone has filled in may stay hidden whatever its type, so the eye puts another one in its place.
  await password(page).fill(PASSWORD)
  for (const [name, type] of [['Tampilkan password', 'text'], ['Sembunyikan password', 'password'], ['Tampilkan password', 'text']]) {
    await password(page).evaluate((el) => el.setAttribute('data-filled-in', ''))
    await eye(page, name).click()
    await expect(password(page)).toHaveAttribute('type', type)
    await expect(password(page)).toHaveAttribute('autocomplete', 'current-password')
    await expect(password(page)).not.toHaveAttribute('data-filled-in')
    await expect(password(page)).toHaveValue(PASSWORD)
  }
  await button(page, 'Buka file').click()
  await expect(button(page, 'Ganti data dengan backup')).toBeVisible()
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
  await typePassword(page, PASSWORD)
  const file = await download(page, 'Unduh')
  await expect(older).toHaveCount(0)

  await pickFile(page, file)
  await openFile(page, PASSWORD)
  await expect(page.getByRole('heading', { name: 'Setelahnya', exact: true }).locator('..')).toContainText('Rp 230.0001 transaksi')
})
