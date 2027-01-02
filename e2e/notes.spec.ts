import type { Page } from '@playwright/test'
import { addWallet, allData, button, formClosed, main, onboard, pickFile, putRows, typeAmount, watchProcessor } from './helpers.ts'
import { expect, test } from './test.ts'

// The note that every expense, income and refund needs, and the suggestions to tap for it (FR-1.11).

const NOON = new Date('2026-12-30T12:00:00+07:00')
const MISSING = 'Isi catatannya dulu.'
const FOOD = ['Sarapan', 'Makan siang', 'Makan malam', 'Kopi', 'Camilan']
/** Nobody's notes get longer than these: the last one is as long as the field takes, without a space to break it. */
const LONG = ['Makan malam bersama keluarga besar di restoran dekat rumah', 'Nasi padang dengan rendang dan es teh manis', 'Ayam geprek level lima untuk teman kantor', 'Martabak manis keju cokelat kacang', 'Bubur ayam dan sate usus depan stasiun', 'x'.repeat(140)]

/** Each used once, so they come after the built-in ones. Together they need three rows, and those only two. */
const RICE = ['Nasi goreng spesial', 'Nasi padang rendang', 'Nasi kuning komplit', 'Nasi bakar ayam suwir', 'Nasi campur Bali', 'Nasi uduk Betawi']

const sheet = (page: Page) => page.getByRole('dialog')
const field = (page: Page) => page.getByRole('textbox', { name: 'Catatan', exact: true })
const suggestions = (page: Page) => page.getByRole('group', { name: 'Saran catatan' }).getByRole('button')
const problem = (page: Page) => sheet(page).getByRole('alert')
const next = (page: Page) => page.getByRole('button', { name: /Lanjut/ }).click()

/** From the grid of categories to the last step. */
async function toDetails(page: Page, category: string, amount = 25_000) {
  await button(page, category).click()
  await typeAmount(page, amount)
  await next(page)
}

/** On the last step: to the grid and back with another category. */
async function changeCategory(page: Page, category: string) {
  await sheet(page).getByRole('button', { name: /^Kategori/ }).click()
  await button(page, category).click()
}

async function changeKind(page: Page, kind: string) {
  await page.getByRole('button', { name: /^Jenis transaksi/ }).click()
  await page.getByRole('option', { name: kind }).click()
}

/** An expense in "Makan & Minum" as the database has it. */
const row = (note: string, date: string, over: object = {}) => ({ id: `${note} ${date}`, type: 'expense', amount: 1_000, categoryId: 'cat-food', walletId: 'wallet-cash', date, time: '08:00', note, createdAt: 1, updatedAt: 1, ...over })
/** Used twice lately, which puts them before the built-in ones. */
const often = (notes: string[]) => notes.flatMap((note) => [row(note, '2026-12-28'), row(note, '2026-12-29')])

/** An app in use on 30 December 2026, with these transactions, at the grid for a new expense. */
async function withRows(page: Page, transactions: ReturnType<typeof row>[]) {
  await page.clock.install({ time: NOON })
  await onboard(page, 500_000)
  await putRows(page, { transactions })
  await page.goto('/?add=expense')
}

test('an expense with a note takes five taps and the digits (PRD §8.1)', async ({ page }) => {
  await onboard(page, 500_000)
  await main(page).getByRole('button', { name: 'Pengeluaran' }).click()
  await button(page, 'Makan & Minum').click()
  await typeAmount(page, 25_000)
  await next(page)
  await expect(suggestions(page)).toHaveText(FOOD)
  await button(page, 'Makan siang').click()
  await button(page, 'Simpan').click()
  await formClosed(page)
  await expect(main(page).getByRole('button', { name: /^Makan siang/ })).toContainText('Makan & Minum')
})

test('an expense, an income and a refund are not saved without a note, and spaces are none', async ({ page }) => {
  await onboard(page, 500_000)
  for (const [kind, category, note] of [['expense', 'Makan & Minum', 'Kopi'], ['income', 'Gaji', 'Lembur'], ['refund', 'Kesehatan', 'Obat']]) {
    await page.goto(kind === 'expense' ? '/?add=expense' : '/?add=income')
    if (kind === 'refund') await page.getByLabel(/refund/).check()
    await toDetails(page, category)
    await expect(field(page)).toHaveAttribute('placeholder', 'Wajib diisi')
    await expect(problem(page)).toHaveCount(0)
    for (const nothing of ['', '   ']) {
      await field(page).fill(nothing)
      await button(page, 'Simpan').click()
      await expect(problem(page), kind).toHaveText(MISSING)
      await expect(field(page)).toHaveAccessibleDescription(MISSING)
      // The keyboard would hide the suggestions, which are quicker.
      await expect(field(page)).not.toBeFocused()
    }
    expect((await allData(page)).transactions.filter((tx) => (tx as { type: string }).type === kind), kind).toEqual([])
    await button(page, note).click()
    await expect(problem(page)).toHaveCount(0)
    await button(page, 'Simpan').click()
    await formClosed(page)
    await expect(main(page).getByRole('button', { name: new RegExp(`^${note}`) })).toBeVisible()
  }
})

test('a transfer still goes without, and its field says so', async ({ page }) => {
  await onboard(page, 500_000)
  await addWallet(page, 'BCA', 0)
  await page.goto('/?add=transfer')
  await typeAmount(page, 100_000)
  await next(page)
  await expect(field(page)).toHaveAttribute('placeholder', 'Opsional')
  await expect(suggestions(page)).toHaveCount(0)
  await sheet(page).getByRole('button', { name: 'Transfer', exact: true }).last().click()
  await formClosed(page)
  await expect(main(page)).toContainText('CashRp 400.000BCARp 100.000')
})

test('notes that come back come first, and typing looks through all of them', async ({ page }) => {
  await withRows(page, [row('Nasi goreng', '2026-12-28'), row('nasi  goreng', '2026-12-27'), row('Kue ulang tahun', '2026-12-29'), row('Pizza', '2026-12-26')])
  await toDetails(page, 'Makan & Minum')
  await expect(suggestions(page)).toHaveText(['Nasi goreng', ...FOOD])

  // One that was used once had no place there, and still is a tap away.
  await field(page).pressSequentially('KUE')
  await expect(suggestions(page)).toHaveText(['Kue ulang tahun'])
  // The field keeps the focus until the tap is over. An iPhone gives it to no button, and the list would change under the finger.
  await button(page, 'Kue ulang tahun').hover()
  await page.mouse.down()
  await expect(field(page)).toBeFocused()
  await page.mouse.up()
  await expect(field(page)).toHaveValue('Kue ulang tahun')
  await expect(field(page)).not.toBeFocused()

  // All of them again, and the chosen one is there to be tapped once more.
  await expect(suggestions(page)).toHaveText(['Nasi goreng', ...FOOD.slice(0, 4), 'Kue ulang tahun'])
  await expect(suggestions(page).and(page.locator('[aria-pressed="true"]'))).toHaveText(['Kue ulang tahun'])
  await button(page, 'Kopi').click()
  await expect(field(page)).toHaveValue('Kopi')
  await expect(suggestions(page)).toHaveText(['Nasi goreng', ...FOOD])
  await button(page, 'Kopi').click()
  await expect(field(page)).toHaveValue('')
  await expect(suggestions(page).and(page.locator('[aria-pressed="true"]'))).toHaveCount(0)

  // A tap while typing always fills it in, also when it was typed in full already.
  await field(page).pressSequentially('kopi')
  await button(page, 'Kopi').click()
  await expect(field(page)).toHaveValue('Kopi')
  await button(page, 'Kopi').click()

  // And anything else can be typed. Leaving the field ends the filter.
  await field(page).pressSequentially('nasi')
  await expect(suggestions(page)).toHaveText(['Nasi goreng'])
  await field(page).pressSequentially(' uduk')
  await expect(suggestions(page)).toHaveCount(0)
  await field(page).blur()
  await expect(suggestions(page)).toHaveText(['Nasi goreng', ...FOOD])
  await button(page, 'Simpan').click()
  await formClosed(page)
  await expect(main(page).getByRole('button', { name: /^nasi uduk/ })).toBeVisible()
})

test('with a real keyboard, Tab goes from the field to the suggestions as they are filtered', async ({ page }) => {
  await withRows(page, [row('Kue ulang tahun', '2026-12-29'), ...often(['Pizza'])])
  await toDetails(page, 'Makan & Minum')
  await field(page).pressSequentially('kue')
  await page.keyboard.press('Tab')
  await expect(button(page, 'Kue ulang tahun')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(field(page)).toHaveValue('Kue ulang tahun')
  await expect(suggestions(page)).toHaveText(['Pizza', ...FOOD.slice(0, 4), 'Kue ulang tahun'])

  // Once more on the same one, and then on to the rest of the form.
  await expect(button(page, 'Kue ulang tahun')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(field(page)).toHaveValue('')
  await field(page).pressSequentially('piz')
  await page.keyboard.press('Tab')
  await expect(suggestions(page)).toHaveText(['Pizza'])
  await page.keyboard.press('Tab')
  await expect(suggestions(page)).toHaveCount(6)
})

test('a stored note opens with all suggestions, and Duplikat copies what is stored', async ({ page }) => {
  await withRows(page, [row('Makan siang', '2026-12-28')])
  await page.goto('/')
  await main(page).getByRole('button', { name: /^Makan siang/ }).click()
  await expect(field(page)).toHaveValue('Makan siang')
  await expect(suggestions(page)).toHaveText(FOOD)
  await expect(button(page, 'Makan siang')).toHaveAttribute('aria-pressed', 'true')

  // Only "Simpan perubahan" changes it, and not to nothing.
  await field(page).fill('')
  await button(page, 'Simpan perubahan').click()
  await expect(problem(page)).toHaveText(MISSING)
  await button(page, 'Duplikat').click()
  await formClosed(page)
  expect((await allData(page)).transactions.map((tx) => (tx as { note: string }).note)).toEqual(['Makan siang', 'Makan siang'])
})

test('another category, kind or refund keeps a typed note and clears one that was only tapped', async ({ page }) => {
  await withRows(page, [row('Bakso', '2026-12-28')])
  await toDetails(page, 'Makan & Minum')
  await button(page, 'Kopi').click()
  await changeCategory(page, 'Makan & Minum')
  await expect(field(page)).toHaveValue('Kopi')
  await changeCategory(page, 'Kesehatan')
  await expect(field(page)).toHaveValue('')
  await expect(suggestions(page)).toHaveText(['Obat', 'Dokter', 'Vitamin', 'BPJS', 'Gym'])

  await field(page).fill('Obat batuk')
  await changeCategory(page, 'Makan & Minum')
  await expect(field(page)).toHaveValue('Obat batuk')
  await changeKind(page, 'Pemasukan')
  await button(page, 'Gaji').click()
  await next(page)
  await expect(field(page)).toHaveValue('Obat batuk')

  await button(page, 'Lembur').click()
  await sheet(page).getByRole('button', { name: /^Kategori/ }).click()
  await page.getByLabel(/refund/).check()
  await button(page, 'Kesehatan').click()
  await expect(field(page)).toHaveValue('')
  await button(page, 'Obat').click()
  await changeKind(page, 'Pengeluaran')
  await button(page, 'Kesehatan').click()
  await next(page)
  await expect(field(page)).toHaveValue('')

  // Another kind starts again, so what was wrong before isn't said there.
  await button(page, 'Simpan').click()
  await expect(problem(page)).toHaveText(MISSING)
  await changeKind(page, 'Pemasukan')
  await button(page, 'Gaji').click()
  await next(page)
  await expect(field(page)).toHaveValue('')
  await expect(problem(page)).toHaveCount(0)

  // A stored one counts as typed.
  await page.goto('/')
  await main(page).getByRole('button', { name: /^Bakso/ }).click()
  await changeKind(page, 'Pemasukan')
  await changeCategory(page, 'Gaji')
  await expect(field(page)).toHaveValue('Bakso')
})

test('a missing note makes no category of "Lainnya"', async ({ page }) => {
  await onboard(page, 500_000)
  await page.goto('/?add=expense')
  const name = async (category: string) => {
    await button(page, 'Lainnya').click()
    await page.getByPlaceholder('Misal: Kopi').fill(category)
    await next(page)
  }
  await name('Kucing')
  await typeAmount(page, 30_000)
  await next(page)
  await expect(suggestions(page)).toHaveCount(0)

  // Not even for a moment, because the app may be closed in it.
  const made = await page.evaluateHandle(() => {
    const made: unknown[] = []
    for (const write of ['add', 'put'] as const) {
      const original = IDBObjectStore.prototype[write]
      IDBObjectStore.prototype[write] = function (...row) {
        if (this.name === 'categories') made.push(row[0])
        return original.apply(this, row)
      }
    }
    return made
  })
  await button(page, 'Simpan').click()
  await expect(problem(page)).toHaveText(MISSING)
  expect(await made.jsonValue()).toEqual([])

  // The name of an existing one is that category, with its suggestions.
  await sheet(page).getByRole('button', { name: /^Kategori/ }).click()
  await name('kesehatan')
  await expect(suggestions(page)).toHaveText(['Obat', 'Dokter', 'Vitamin', 'BPJS', 'Gym'])
  await button(page, 'Obat').click()
  await sheet(page).getByRole('button', { name: /^Kategori/ }).click()
  await name('Kucing')
  await expect(field(page)).toHaveValue('')

  await field(page).fill('Pakan')
  await button(page, 'Simpan').click()
  await formClosed(page)
  expect(await made.jsonValue()).toEqual([expect.objectContaining({ name: 'Kucing' })])
  await page.goto('/?add=expense')
  await toDetails(page, 'Kucing')
  await expect(suggestions(page)).toHaveText(['Pakan'])
})

test('an old transaction without a note goes and comes back as it was, and only needs one to be saved or copied', async ({ page }) => {
  await page.clock.install({ time: NOON })
  await page.goto('/')
  await button(page, 'Pulihkan data').click()
  await pickFile(page, 'e2e/fixtures/backup-2026-08-20-with-pin.json')
  await button(page, 'Ganti data dengan backup').click()
  await expect(page.getByText('Transaksi terakhir')).toBeVisible()
  const transactions = async () => new Map((await allData(page)).transactions.map((tx) => [(tx as { id: string }).id, tx as { note: string; date: string }]))
  const before = await transactions()
  const [id, old] = [...before].find(([, tx]) => tx.note === '' && 'categoryId' in tx)!
  const open = async () => {
    await page.goto('/riwayat?periode=semua')
    await main(page).getByRole('button', { name: /^Makan & Minum/ }).click()
    await expect(field(page)).toHaveValue('')
  }

  await open()
  await button(page, 'Hapus').click()
  await formClosed(page)
  await button(page, 'Urungkan').click()
  await expect(main(page).getByRole('button', { name: /^Makan & Minum/ })).toBeVisible()
  expect(await transactions()).toEqual(before)

  await open()
  for (const action of ['Duplikat', 'Simpan perubahan']) {
    await button(page, action).click()
    await expect(problem(page)).toHaveText(MISSING)
    await button(page, 'Kopi').click()
    await button(page, 'Kopi').click()
    await expect(problem(page)).toHaveCount(0)
  }
  expect(await transactions()).toEqual(before)

  // The copy is of the stored expense, which needs one, also when the form has become a transfer.
  await changeKind(page, 'Transfer')
  await button(page, 'Duplikat').click()
  await expect(problem(page)).toHaveText(MISSING)
  await field(page).fill('Kopi')
  await button(page, 'Duplikat').click()
  await formClosed(page)
  const copied = await transactions()
  expect(copied.get(id)).toEqual(old)
  expect([...copied.values()].filter((tx) => tx.note === 'Kopi')).toEqual([expect.objectContaining({ date: '2026-12-30' })])

  await open()
  await button(page, 'Camilan').click()
  await button(page, 'Simpan perubahan').click()
  await formClosed(page)
  expect((await transactions()).get(id)).toMatchObject({ note: 'Camilan', date: old.date })
})

test('the field comes into view when its note is missing', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 320 })
  await withRows(page, often(LONG))
  // More than there is, so that a warning is between the field and the button as well.
  await toDetails(page, 'Makan & Minum', 900_000)
  for (const time of ['the first time', 'and again']) {
    await sheet(page).evaluate((el) => el.scrollTo(0, el.scrollHeight))
    await expect(field(page), time).not.toBeInViewport()
    await button(page, 'Simpan').click()
    await expect(field(page), time).toBeInViewport({ ratio: 0.99 })
    await expect(problem(page), time).toBeInViewport({ ratio: 0.99 })
  }
})

for (const width of [320, 360, 390]) {
  test(`six long suggestions fit a ${width} px wide phone, each as high as a finger needs`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await withRows(page, often(LONG))
    await toDetails(page, 'Makan & Minum')
    await expect(suggestions(page)).toHaveCount(6)
    await page.evaluate(() => document.fonts.ready)
    const edges = await sheet(page).evaluate((el) => ({ left: el.getBoundingClientRect().left, right: el.getBoundingClientRect().right }))
    const boxes = await suggestions(page).evaluateAll((all) => all.map((el) => ({ ...el.getBoundingClientRect().toJSON(), cut: el.scrollWidth - el.clientWidth }) as DOMRect & { cut: number }))
    for (const box of boxes) {
      expect(box.height).toBeGreaterThanOrEqual(44)
      expect(box.left).toBeGreaterThanOrEqual(edges.left)
      expect(box.right).toBeLessThanOrEqual(edges.right)
      expect(box.cut).toBe(0)
    }
    // Two beside each other, so there are never more than three rows.
    expect(Math.max(...boxes.map((box) => box.bottom)) - Math.min(...boxes.map((box) => box.top))).toBeLessThanOrEqual(3 * 44 + 2 * 8)
    expect(await sheet(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  })
}

test('Simpan is on a 390 x 844 screen without scrolling, with six long suggestions', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await withRows(page, often(LONG))
  await toDetails(page, 'Makan & Minum')
  await expect(suggestions(page)).toHaveCount(6)
  await expect(button(page, 'Simpan')).toBeInViewport({ ratio: 1 })
  // And while it says that the note is missing.
  await button(page, 'Simpan').click()
  await expect(problem(page)).toBeVisible()
  await expect(button(page, 'Simpan')).toBeInViewport({ ratio: 1 })
  expect(await sheet(page).evaluate((el) => el.scrollTop)).toBe(0)

  await page.goto('/')
  await main(page).getByRole('button', { name: new RegExp(`^${LONG[0]}`) }).first().click()
  await expect(suggestions(page)).toHaveCount(6)
  for (const name of ['Simpan perubahan', 'Duplikat', 'Hapus']) await expect(button(page, name)).toBeInViewport({ ratio: 1 })
  expect(await sheet(page).evaluate((el) => el.scrollTop)).toBe(0)
})

// What an iPhone leaves of the app above its keyboard, in Safari with its bars.
for (const [width, height, left] of [[390, 844, 417], [360, 740, 340], [320, 568, 250]]) {
  test(`above the keyboard of a ${width} px wide phone are the field and the first suggestions, and nothing moves while typing`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await withRows(page, [...often(LONG.slice(0, 5)), row('Kue ulang tahun', '2026-12-27')])
    await toDetails(page, 'Makan & Minum')
    await field(page).tap()
    await page.setViewportSize({ width, height: left })
    const expectInView = async () => {
      await expect(field(page)).toBeInViewport({ ratio: 0.99 })
      const tops = await suggestions(page).evaluateAll((all) => all.map((el) => el.getBoundingClientRect().top))
      for (const [i, top] of tops.entries()) if (top === tops[0]) await expect(suggestions(page).nth(i)).toBeInViewport({ ratio: 0.99 })
    }
    await expectInView()

    // There are three rows already, and there are never more.
    const places = () => Promise.all([field(page), button(page, 'Simpan')].map(async (el) => (await el.boundingBox())!.y))
    const before = await places()
    for (const letter of 'kue') {
      await page.keyboard.type(letter)
      expect(await places(), letter).toEqual(before)
    }
    await expect(suggestions(page)).toHaveText(['Kue ulang tahun'])
    await expectInView()

    // One tap is enough, although the list changes under the finger.
    await suggestions(page).tap()
    await expect(field(page)).toHaveValue('Kue ulang tahun')
    await expect(field(page)).not.toBeFocused()
    await field(page).fill('Kue')
    await button(page, 'Simpan').tap()
    await formClosed(page)
    await page.setViewportSize({ width, height })
    await expect(main(page).getByRole('button', { name: /^Kue .*-Rp 25\.000/ })).toBeVisible()
  })
}

test('every match is there to be tapped, also in a row that was not there before', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await withRows(page, RICE.map((note) => row(note, '2026-12-27')))
  await toDetails(page, 'Makan & Minum')
  const height = async () => (await page.getByRole('group', { name: 'Saran catatan' }).boundingBox())!.height
  const before = await height()
  const first = await suggestions(page).allTextContents()
  await field(page).pressSequentially('nasi')
  await expect(suggestions(page)).toHaveCount(6)
  for (const note of RICE) await expect(button(page, note)).toBeInViewport({ ratio: 1 })
  expect(await height()).toBeGreaterThan(before)
  const last = (await suggestions(page).allTextContents())[5]
  await suggestions(page).nth(5).tap()
  await expect(field(page)).toHaveValue(last)

  // The row is given back with the tap, and not before: the field may be left for something above or below it.
  await button(page, 'Kopi').tap()
  expect(await height()).toBe(before)
  await field(page).fill('nasi')
  const taken = await height()
  await field(page).blur()
  await expect(suggestions(page)).toHaveText(first)
  expect(await height()).toBe(taken)
})

test('one tap on Simpan is enough, whatever was typed', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 340 })
  // Used once, so it is not among the first six, which fit in two rows. With it there are three. No other one has a V.
  const fruit = 'Vitamin dan buah untuk teman yang sedang sakit'
  await withRows(page, [...often(['Pizza']), row(fruit, '2026-12-27', { id: 'fruit' }), ...RICE.map((note) => row(note, '2026-12-26'))])
  const moreThanFits = () => sheet(page).evaluate((el) => el.scrollHeight - el.clientHeight)

  // Typed in full, as it was written before, or a word that so many have that they need a row more.
  for (const typed of [fruit, 'nasi']) {
    await page.goto('/?add=expense')
    await toDetails(page, 'Makan & Minum')
    await field(page).pressSequentially(typed)
    expect(await moreThanFits()).toBeGreaterThan(0)
    await button(page, 'Simpan').click()
    await formClosed(page)
  }

  // And the other way round: it was the chosen one, and something else is typed.
  await page.goto('/?edit=fruit')
  await expect(button(page, fruit)).toHaveAttribute('aria-pressed', 'true')
  await field(page).fill('Lain')
  await button(page, 'Simpan perubahan').click()
  await formClosed(page)
})

/** What the step to the note costs the processor, and ten letters in it: the least of three times. */
async function noteCosts(page: Page) {
  const { busy, stop } = await watchProcessor(page)
  const steps: number[] = []
  const letters: number[] = []
  for (let i = 0; i < 3; i++) {
    await page.goto('/?add=expense')
    await button(page, 'Makan & Minum').click()
    await typeAmount(page, 25_000)
    // The balance is there once every transaction is read, and the suggestions come from the same ones.
    await expect(main(page)).toContainText('Transaksi terakhir')
    await page.waitForTimeout(500)
    const before = await busy()
    await next(page)
    await expect(button(page, 'Kopi')).toBeVisible()
    const opened = await busy()
    await field(page).focus()
    const focused = await busy()
    await page.keyboard.type('makan nomo')
    await expect(field(page)).toHaveValue('makan nomo')
    steps.push(opened - before)
    letters.push((await busy()) - focused)
  }
  await stop()
  return { step: Math.min(...steps), letters: Math.min(...letters) }
}

test('15,000 transactions hardly slow the suggestions down', async ({ page }) => {
  test.slow()
  await withRows(page, [row('Bakso', '2026-12-28')])
  const few = await noteCosts(page)
  // All different and all in this category, which is the most work there can be.
  await putRows(page, { transactions: Array.from({ length: 15_000 }, (_, i) => row(`Makan nomor ${i}`, '2026-12-29')) })
  const many = await noteCosts(page)
  // They come to about 2 to 3 and 1.5. Going through every transaction again for each letter would make it 30.
  expect(many.step / few.step, 'the step to the note').toBeLessThan(10)
  expect(many.letters / few.letters, 'ten letters').toBeLessThan(5)
})
