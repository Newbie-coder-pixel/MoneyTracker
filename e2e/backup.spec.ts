import { readFile } from 'node:fs/promises'
import type { Locator, Page } from '@playwright/test'
import { addShareMenu, addWallet, allData, backUp, button, deleteAll, deleteAllHere, download, firstScreens, hideApp, leaveFor, main, makeFile, onboard, paste, pickFile, setPin, showApp, spend, typePassword, typePin } from './helpers.ts'
import { expect, test } from './test.ts'

const PASSWORD = 'kopi café 77'
const WRONG = 'Password salah, atau filenya rusak. Data di HP ini tidak diubah.'

const json = (content: object) => ({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(content)) })
const never = (page: Page) => page.getByText('Belum pernah backup.')
const startBackup = (page: Page) => page.getByRole('button', { name: /Backup sekarang/ }).click()
/** The password of a new file: the one that the app made, or the field to type one. */
const generated = (page: Page) => page.getByLabel('Password untuk file ini')
const typed = (page: Page) => page.getByLabel('Password (minimal 8 karakter)')
const saved = (page: Page) => page.getByLabel('Password sudah saya simpan')
/** The password of a file that is there already: in "Coba buka file ini", and in Pulihkan. */
const again = (page: Page) => page.getByLabel('Ketik password-nya lagi')
const password = (page: Page) => page.getByLabel('Password file backup')
/** What a password manager keeps the password in this field under. */
const account = (field: Locator) => field.page().locator('form', { has: field }).locator('input[autocomplete="username"]')
/** Counts what is downloaded from here on. */
function downloads(page: Page) {
  const names: string[] = []
  page.on('download', (file) => names.push(file.suggestedFilename()))
  return names
}

/**
 * An iPhone puts a text replacement ("omw") in the place of the word, which it selects first. Refused,
 * that word has to stay, and what is typed next goes on after it.
 */
async function expectNoReplacement(field: Locator) {
  await field.fill('kopi omw')
  const refused = await field.evaluate((el: HTMLInputElement | HTMLTextAreaElement) => {
    el.focus()
    el.setSelectionRange(5, 8)
    return !el.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertReplacementText', data: 'On my way!', cancelable: true, bubbles: true }))
  })
  expect(refused).toBe(true)
  await field.page().keyboard.type(' 77')
  await expect(field).toHaveValue('kopi omw 77')
}

async function openFile(page: Page, text: string) {
  await password(page).fill(text)
  await button(page, 'Buka file').click()
}

/** Everything that the browser has stored, as text. */
const everythingStored = (page: Page) =>
  page.evaluate(async () => {
    const answer = <T>(request: IDBRequest<T>) => new Promise<T>((resolve) => (request.onsuccess = () => resolve(request.result)))
    const stored: unknown[] = [{ ...localStorage }, { ...sessionStorage }, history.state, document.cookie]
    for (const { name } of await indexedDB.databases()) {
      const database = await answer(indexedDB.open(name!))
      for (const table of database.objectStoreNames) stored.push(await answer(database.transaction(table).objectStore(table).getAll()))
      database.close()
    }
    return JSON.stringify(stored)
  })

/**
 * A field that a phone can fill in. It may keep such a field hidden from then on whatever its type,
 * so the eye puts another one in its place.
 */
async function expectTheEyeToWork(field: Locator) {
  await expect(field).toHaveAttribute('type', 'password')
  await field.fill(PASSWORD)
  for (const [name, type] of [['Tampilkan password', 'text'], ['Sembunyikan password', 'password'], ['Tampilkan password', 'text']]) {
    await field.evaluate((el) => el.setAttribute('data-filled-in', ''))
    await field.locator('..').getByRole('button', { name, exact: true }).click()
    await expect(field).toHaveAttribute('type', type)
    await expect(field).toHaveAttribute('autocomplete', 'current-password')
    await expect(field).not.toHaveAttribute('data-filled-in')
    await expect(field).toHaveValue(PASSWORD)
  }
  // With the eye on it is plain text, which an iPhone has replacements for.
  await expectNoReplacement(field)
  await field.fill(PASSWORD)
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

test('the form for a new password has no input for a phone to take over, and shows the generated password at once', async ({ page }) => {
  // What an iPhone SE has left for a page in Safari.
  await page.setViewportSize({ width: 375, height: 548 })
  await onboard(page, 250_000)
  await page.goto('/lainnya/backup')
  await startBackup(page)
  const form = main(page).locator('form')
  /** Nothing on it is hidden, so there is nothing to show either. */
  const onlyTheCheckbox = async () => {
    await expect(form.locator('input')).toHaveCount(1)
    await expect(form.getByRole('checkbox', { name: 'Password sudah saya simpan' })).toBeVisible()
    await expect(page.getByRole('button', { name: /^(Tampilkan|Sembunyikan)/ })).toHaveCount(0)
  }
  await expect(generated(page)).toHaveText(/^([a-z]{4}-){5}[a-z]{4}$/)
  for (const shown of [generated(page), button(page, 'Salin'), button(page, 'Buat lagi')]) await expect(shown).toBeInViewport({ ratio: 1 })
  const made = await generated(page).innerText()
  await expect(form.locator('textarea')).toHaveCount(0)
  await onlyTheCheckbox()

  await button(page, 'Ketik password sendiri').click()
  await expect(typed(page)).toBeFocused()
  await expect(generated(page)).toHaveCount(0)
  await onlyTheCheckbox()

  // On the way back it is the same one, which may be saved already.
  await button(page, 'Buat password kuat').click()
  await expect(generated(page)).toHaveText(made)
  await expect(form.locator('textarea')).toHaveCount(0)
})

test('a typed password is one line that can always be read, with nothing but what was typed or pasted', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await onboard(page, 250_000)
  await page.goto('/lainnya/backup')
  await startBackup(page)
  await button(page, 'Ketik password sendiri').click()
  const field = typed(page)
  const { height } = (await field.boundingBox())!

  // Enter closes the keyboard of a phone, and adds nothing.
  await field.pressSequentially('kopi susu')
  await field.press('Enter')
  await expect(field).toHaveValue('kopi susu')
  await expect(field).not.toBeFocused()

  // Pasted, only the line breaks go. The rest is kept somewhere else just like this.
  await paste(field, 'it’s—\nkopi “susu”\r\n77\n')
  await expect(field).toHaveValue('it’s—kopi “susu”77')
  await field.pressSequentially('!')
  await expect(field).toHaveValue('it’s—kopi “susu”77!')
  await paste(field, 'it’s—ok “77”')
  await field.selectText()
  await field.press('Backspace')
  await expect(field).toHaveValue('')
  await field.press('ControlOrMeta+z')
  await expect(field).toHaveValue('it’s—ok “77”')
  await paste(field, 'kopi susu '.repeat(9).trim())
  await expect(field).toHaveCSS('-webkit-text-security', 'none')
  expect((await field.boundingBox())!.height).toBe(height)
  expect(await field.evaluate((el) => [el.scrollWidth > el.clientWidth, el.scrollHeight > el.clientHeight])).toEqual([true, false])

  await expectNoReplacement(field)
  for (const [name, value] of [['autocomplete', 'off'], ['autocapitalize', 'none'], ['autocorrect', 'off'], ['spellcheck', 'false'], ['writingsuggestions', 'false']]) await expect(field).toHaveAttribute(name, value)
})

test('smart punctuation never gets into a typed password, and its file opens with what was typed', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await onboard(page, 250_000)
  await page.goto('/lainnya/backup')
  await startBackup(page)
  await button(page, 'Ketik password sendiri').click()
  const field = typed(page)
  /** What a phone puts in the field, one character at a time. */
  const phoneTypes = async (text: string) => {
    for (const character of text) await page.keyboard.insertText(character)
  }
  for (const [arrives, expected] of [['‘kopi’ “susu”', `'kopi' "susu"`], ['it’s–ok', "it's--ok"], ['it’s—ok', "it's--ok"]]) {
    await field.fill('')
    await phoneTypes(arrives)
    await expect(field, arrives).toHaveValue(expected)
  }

  // The dash comes after the first hyphen, which is deleted first or replaced.
  await field.fill("it's-")
  await field.press('Backspace')
  await phoneTypes('—ok')
  await expect(field).toHaveValue("it's--ok")
  await field.fill("it's-")
  const refused = await field.evaluate((el: HTMLTextAreaElement) => {
    el.setSelectionRange(4, 5)
    const replacement = { inputType: 'insertReplacementText', data: '—', bubbles: true }
    if (!el.dispatchEvent(new InputEvent('beforeinput', { ...replacement, cancelable: true }))) return true
    el.setRangeText('—', 4, 5, 'end')
    el.dispatchEvent(new InputEvent('input', replacement))
    return false
  })
  expect(refused).toBe(false)
  await phoneTypes('ok')
  await expect(field).toHaveValue("it's--ok")

  // In the middle, what comes next goes on from there.
  await field.fill('its ok 77')
  await field.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(2, 2))
  await phoneTypes('’x—y')
  await expect(field).toHaveValue("it'x--ys ok 77")
  await paste(field, '’77')
  await field.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 0))
  await phoneTypes('’')
  await expect(field).toHaveValue("'’77")

  await field.fill('')
  await phoneTypes('it’s—ok')
  await saved(page).check()
  await button(page, 'Buat file dengan password').click()
  await button(page, 'Coba buka file ini').click()
  for (const [text, answer] of [['it’s—ok', 'File ini tidak terbuka dengan password itu.'], ["it's--ok", 'Berhasil. File ini terbuka dengan password itu.']]) {
    await again(page).fill(text)
    await expect(again(page)).toHaveValue(text)
    await button(page, 'Coba buka').click()
    await expect(page.getByText(answer)).toBeVisible()
  }
  const file = await download(page, 'Unduh')
  await pickFile(page, file)
  await openFile(page, 'it’s—ok')
  await expect(page.getByText(WRONG)).toBeVisible()
  await openFile(page, "it's--ok")
  await expect(button(page, 'Ganti data dengan backup')).toBeVisible()

  // Opening a file changes nothing about what is typed: older files may have such a password.
  await button(page, 'Sudah tersimpan').click()
  await startBackup(page)
  await button(page, 'Ketik password sendiri').click()
  await paste(field, 'it’s—ok “77”')
  await saved(page).check()
  await button(page, 'Buat file dengan password').click()
  await pickFile(page, await download(page, 'Unduh'))
  await openFile(page, `it's--ok "77"`)
  await expect(page.getByText(WRONG)).toBeVisible()
  await password(page).fill('')
  await password(page).focus()
  await phoneTypes('it’s—ok “77”')
  await button(page, 'Buka file').click()
  await expect(button(page, 'Ganti data dengan backup')).toBeVisible()
})

test('a password has to be saved before the file is made, and again after every change', async ({ page }) => {
  await onboard(page, 250_000)
  await page.goto('/lainnya/backup')
  await startBackup(page)
  const make = button(page, 'Buat file dengan password')
  /** The file can't be made until the box is ticked, and from then on it can. */
  const confirm = async () => {
    await expect(saved(page)).not.toBeChecked()
    await expect(make).toBeDisabled()
    await saved(page).check()
    await expect(make).toBeEnabled()
  }
  // For a generated one, for another one, for one that is typed, and on the way back.
  await confirm()
  await button(page, 'Buat lagi').click()
  await confirm()
  await button(page, 'Ketik password sendiri').click()
  await confirm()

  // Nothing is made from a password that is too short, or that has a space nobody sees.
  const [short, space] = [page.getByText('Password minimal 8 karakter.'), page.getByText('Password tidak boleh diawali atau diakhiri spasi. Hapus spasi itu, lalu coba lagi.')]
  for (const [text, problem, other] of [['1234567', short, space], ['kucing oren ', space, short], [' kucing oren', space, short]] as const) {
    await typed(page).fill(text)
    await expect(page.getByRole('alert')).toHaveCount(0)
    await confirm()
    await make.click()
    await expect(problem).toBeVisible()
    await expect(other).toHaveCount(0)
    await expect(typed(page)).toHaveValue(text)
  }
  await typed(page).fill('kucing oren')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await confirm()
  await button(page, 'Buat password kuat').click()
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
  await startBackup(page)
  const older = await generated(page).innerText()
  await button(page, 'Buat lagi').click()
  await expect(generated(page)).not.toHaveText(older)
  const made = await generated(page).innerText()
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
  await again(page).fill(older)
  await button(page, 'Coba buka').click()
  await expect(page.getByText('File ini tidak terbuka dengan password itu.')).toBeVisible()
  await again(page).fill(made)
  await expect(page.getByText('File ini tidak terbuka dengan password itu.')).toHaveCount(0)
  await again(page).press('Enter')
  await expect(page.getByText('Berhasil. File ini terbuka dengan password itu.')).toBeVisible()
  expect(await allData(page)).toEqual(before)

  const file = await download(page, 'Unduh')
  const text = await readFile(file, 'utf8')
  expect(text.split('\n').slice(0, 4).join('\n')).toContain('Backup ini terkunci dengan password. Buka di Money Tracker, di bagian Pulihkan.')
  expect(text).not.toContain(made)
  await button(page, 'Sudah tersimpan').click()
  await expect(page.getByText('Terakhir:')).toBeVisible()
  expect(await everythingStored(page)).not.toContain(made)

  await pickFile(page, file)
  await openFile(page, made)
  await expect(button(page, 'Ganti data dengan backup')).toBeVisible()
})

for (const kind of ['generated', 'typed'] as const) {
  test(`saving a ${kind} password takes longer than the lock allows: everything is as it was, and the password stays the same until its file has left the phone`, async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-30T21:50:00+07:00') })
    await onboard(page, 250_000)
    await setPin(page, '4321')
    await page.goto('/lainnya/backup')
    await typePin(page, '4321')
    await startBackup(page)
    if (kind === 'typed') {
      await button(page, 'Ketik password sendiri').click()
      await typed(page).fill("kucing it's--ok")
    }
    const text = kind === 'typed' ? "kucing it's--ok" : await generated(page).innerText()
    /** What the form shows is this password. */
    const expectTheSame = async () => {
      if (kind === 'typed') await expect(typed(page)).toHaveValue(text)
      else await expect(generated(page)).toHaveText(text)
    }
    await saved(page).check()

    // Two minutes in the app where the password is saved.
    await leaveFor(page, '02:00')
    await expect(page.getByRole('heading', { name: 'Masukkan PIN' })).toBeVisible()
    await expect(kind === 'typed' ? typed(page) : generated(page)).toBeHidden()
    expect(await everythingStored(page)).not.toContain(text)
    await typePin(page, '4321')
    await expectTheSame()
    await expect(saved(page)).toBeChecked()

    // Also after "Batal", and for a file that is made but hasn't left the phone. Then it has to be said again.
    await button(page, 'Batal').click()
    await startBackup(page)
    await expectTheSame()
    await expect(saved(page)).not.toBeChecked()
    await saved(page).check()
    await button(page, 'Buat file dengan password').click()
    await expect(button(page, 'Unduh')).toBeVisible()
    await button(page, 'Batal').click()
    await startBackup(page)
    await expectTheSame()

    // The file that was made is still there after a lock as well. Once it has left the phone, also when nobody says
    // that it is saved, the next one gets another password.
    await saved(page).check()
    await button(page, 'Buat file dengan password').click()
    await expect(button(page, 'Unduh')).toBeVisible()
    await leaveFor(page, '02:00')
    await expect(button(page, 'Unduh')).toBeHidden()
    await typePin(page, '4321')
    const file = await download(page, 'Unduh')
    await button(page, 'Batal').click()
    await startBackup(page)
    await expect(generated(page)).toBeVisible()
    await expect(generated(page)).not.toHaveText(text)
    await button(page, 'Ketik password sendiri').click()
    await expect(typed(page)).toHaveValue('')
    await pickFile(page, file)
    await openFile(page, text)
    await expect(button(page, 'Ganti data dengan backup')).toBeVisible()
  })
}

test('the share menu and the file picker take longer than the lock allows: the file is shared, and the picked one is there', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-30T21:50:00+07:00') })
  await onboard(page, 250_000)
  await setPin(page, '4321')
  const { promise: closed, resolve: close } = Promise.withResolvers<void>()
  const menu = await addShareMenu(page, closed)
  await page.goto('/lainnya/backup')
  await typePin(page, '4321')
  await makeFile(page)
  await button(page, 'Bagikan').click()
  await expect.poll(() => menu.opened.length).toBe(1)
  // In WhatsApp, which the share menu opened.
  await leaveFor(page, '03:00')
  close()
  await expect(page.getByText('Terakhir:')).toBeHidden()
  await typePin(page, '4321')
  await expect(page.getByText('Terakhir: 30 Des 2026')).toBeVisible()

  // The file picker is another app too. What it brings back arrives underneath the lock.
  await hideApp(page)
  await page.clock.runFor('02:00')
  await pickFile(page, { name: menu.opened[0].name, mimeType: 'application/json', buffer: Buffer.from(menu.opened[0].text) })
  await showApp(page)
  await expect(page.getByRole('heading', { name: 'Masukkan PIN' })).toBeVisible()
  await expect(button(page, 'Ganti data dengan backup')).toBeHidden()
  await typePin(page, '4321')
  await expect(button(page, 'Ganti data dengan backup')).toBeVisible()
})

test('a typed password is forgotten when the app is started again and when all data is deleted', async ({ page }) => {
  await onboard(page, 250_000)
  await page.goto('/lainnya/backup')
  const typeOne = async () => {
    await startBackup(page)
    await button(page, 'Ketik password sendiri').click()
    await typed(page).fill(PASSWORD)
  }
  const expectItGone = async () => {
    await startBackup(page)
    await expect(generated(page)).toBeVisible()
    await button(page, 'Ketik password sendiri').click()
    await expect(typed(page)).toHaveValue('')
  }
  await typeOne()
  await page.reload()
  await expectItGone()

  // From here on without loading the page again, which would clear the memory by itself.
  await page.evaluate(() => Object.assign(window, { sameLoad: true }))
  await typed(page).fill(PASSWORD)
  await button(page, 'Kembali').click()
  await page.getByRole('link', { name: /Pengaturan/ }).click()
  await deleteAllHere(page, 'Ya, hapus semuanya')
  await firstScreens(page, 100_000)
  await page.getByRole('link', { name: 'Lainnya' }).click()
  await page.getByRole('link', { name: /Backup & Ekspor/ }).click()
  await expectItGone()
  expect(await page.evaluate(() => 'sameLoad' in window)).toBe(true)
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

test('"Coba buka file ini" and Pulihkan have a real password field with an entry of its own for every file, and the eye works in both', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-30T21:49:00+07:00') })
  await onboard(page, 250_000)
  await page.goto('/lainnya/backup')
  const files: { name: string; tried: string; restored: string }[] = []
  for (const second of [10, 40]) {
    await page.clock.setSystemTime(new Date(`2026-12-30T21:50:${second}+07:00`))
    await startBackup(page)
    // The name is of the moment the data was read, however long the password took.
    await page.clock.runFor(second === 40 ? '15:00' : '00:01')
    await typePassword(page, PASSWORD)
    await button(page, 'Coba buka file ini').click()
    const tried = await account(again(page)).inputValue()
    await expectTheEyeToWork(again(page))
    await button(page, 'Coba buka').click()
    await expect(page.getByText('Berhasil. File ini terbuka dengan password itu.')).toBeVisible()
    const started = page.waitForEvent('download')
    await button(page, 'Unduh').click()
    const file = await started
    await button(page, 'Sudah tersimpan').click()
    await expect(button(page, 'Sudah tersimpan')).toHaveCount(0)
    const name = file.suggestedFilename()
    await pickFile(page, { name, mimeType: 'application/json', buffer: await readFile(await file.path()) })
    await expect(page.getByText(`${name} dilindungi password.`)).toBeVisible()
    files.push({ name, tried, restored: await account(password(page)).inputValue() })
  }
  // Two files of the same minute: the seconds keep the second one from taking the place of the first.
  expect(files[0]).toEqual({ name: 'money-tracker-backup-2026-12-30 2150.json', tried: 'Backup 2026-12-30 2150', restored: 'Backup 2026-12-30 2150' })
  expect(files[1].name).toMatch(/^money-tracker-backup-2026-12-30 21504\d\.json$/)
  expect(files[1].tried).toBe(files[1].restored)
  expect(files[1].name).toBe(`money-tracker-backup-${files[1].restored.replace('Backup ', '')}.json`)

  await expectTheEyeToWork(password(page))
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

  // Its password is forgotten now.
  await startBackup(page)
  await expect(generated(page)).toBeVisible()
  await button(page, 'Ketik password sendiri').click()
  await expect(typed(page)).toHaveValue('')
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

  // The app was started again, as after a visit to the downloads: it can still be confirmed.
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
  // The password that is saved already is still good, because no file with it has left the phone.
  await expect(typed(page)).toHaveValue(PASSWORD)
  await saved(page).check()
  await button(page, 'Buat file dengan password').click()
  const file = await download(page, 'Unduh')
  await expect(older).toHaveCount(0)

  await pickFile(page, file)
  await openFile(page, PASSWORD)
  await expect(page.getByRole('heading', { name: 'Setelahnya', exact: true }).locator('..')).toContainText('Rp 230.0001 transaksi')
})
