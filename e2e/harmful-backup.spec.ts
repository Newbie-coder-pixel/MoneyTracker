import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { button, main, onboard, pickFile, putRows, watchProcessor, type Data } from './helpers.ts'
import { expect, test } from './test.ts'

// Files that nobody's app has made: each has something in it that used to lock the phone or keep
// Beranda from opening (FR-9.2). They are refused or do nothing, and neither does the same data in
// a phone that restored such a file with an older version.

/** A real backup with made-up data. On 20 August 2026 it showed Cash Rp 575.000. */
const backup = (): { data: Data } => JSON.parse(readFileSync('e2e/fixtures/backup-2026-08-20-with-pin.json', 'utf8'))
const NOON = new Date('2026-12-30T12:00:00+07:00')

/** Picks this text as the backup of a new phone. */
async function pickOnNewPhone(page: Page, text: string) {
  await page.clock.install({ time: NOON })
  await page.goto('/')
  await button(page, 'Pulihkan data').click()
  await pickFile(page, { name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(text) })
}

/** Puts rows in the database of an app that is in use, and opens it again. */
async function putOnPhone(page: Page, data: Data) {
  await putRows(page, data)
  await page.goto('/')
}

/** Showing these 200,000 characters kept an iPhone's browser busy for 18 seconds on a fast computer, and twice as many for more than a minute. */
const LONG = 'aא'.repeat(100_000)

const expectBeranda = (page: Page, timeout?: number) => expect(page.getByRole('heading', { name: 'Transaksi terakhir' })).toBeVisible({ timeout })

/** What opening the app costs the processor: the least of three times. */
async function startCost(page: Page): Promise<number> {
  const costs: number[] = []
  for (let i = 0; i < 3; i++) {
    const { busy, stop } = await watchProcessor(page)
    await page.reload()
    await expectBeranda(page, 30_000)
    costs.push(await busy())
    await stop()
  }
  return Math.min(...costs)
}

/** How many times as much it costs with this file as with a normal one, on the same computer. */
async function costWith(page: Page, file: object): Promise<number> {
  await pickOnNewPhone(page, JSON.stringify(backup()))
  await button(page, 'Ganti data dengan backup').click()
  await expectBeranda(page)
  const normal = await startCost(page)
  await page.goto('/lainnya/backup')
  await pickFile(page, { name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) })
  await page.getByLabel(/untuk melanjutkan/).fill('GANTI')
  await button(page, 'Ganti data dengan backup').click()
  await expectBeranda(page, 30_000)
  return (await startCost(page)) / normal
}
/** Both files below come to 5 or 6, also on a computer that is far too busy. */
const MOST = 15

test.describe('a setting that would lock the phone with a PIN nobody knows', () => {
  const LOCK = '{"key":"__proto__","value":{"pinHash":"x","pinSalt":"y"}}'

  test('is left out of a file', async ({ page }) => {
    await pickOnNewPhone(page, JSON.stringify(backup()).replace('"settings":[', `"settings":[${LOCK},`))
    await button(page, 'Ganti data dengan backup').click()
    await expectBeranda(page)
    await page.reload()
    await expectBeranda(page)
  })

  test('does nothing on a phone that has it already', async ({ page }) => {
    await onboard(page, 100_000)
    await putOnPhone(page, { settings: [JSON.parse(LOCK)] })
    await expectBeranda(page)
  })
})

test.describe('a name or text that the screens cannot show', () => {
  test('is refused in a file, and says where it is', async ({ page }) => {
    const file = backup()
    const cases: [string, (data: Data) => void][] = [
      ['kategori baris 1 tidak valid (ikon)', (data) => (data.categories[0].icon = 'constructor')],
      ['dompet baris 1 tidak valid (warna)', (data) => (data.wallets[0].color = { a: 1 })],
      ['transaksi baris 1 tidak valid (isi)', (data) => (data.transactions[0].note = { a: 1 })],
      ['transaksi rutin baris 1 tidak valid (isi)', (data) => (data.recurring[0].template = { ...(data.recurring[0].template as object), note: { a: 1 } })],
      ['dompet baris 1 tidak valid (nama)', (data) => (data.wallets[0].name = LONG)],
      ['transaksi baris 1 tidak valid (isi)', (data) => (data.transactions[0].note = LONG)],
      ['pengingat baris 1 tidak valid (isi)', (data) => (data.reminders = [{ id: 'r', kind: 'bill', refId: 'x', title: 'x', body: 'x', dueAt: 1, status: 'active', link: 'https://example.com/' }])],
    ]
    await pickOnNewPhone(page, JSON.stringify(file))
    await expect(button(page, 'Ganti data dengan backup')).toBeVisible()
    for (const [message, change] of cases) {
      const { data } = structuredClone(file)
      change(data)
      await pickFile(page, { name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...file, data })) })
      await expect(page.getByRole('alert')).toContainText(message)
      await expect(button(page, 'Ganti data dengan backup')).toHaveCount(0)
    }
  })

  test('does not keep a phone that has it already from opening any screen', async ({ page }) => {
    await onboard(page, 100_000)
    const at = NOON.getTime()
    const text = { a: 1 }
    await putOnPhone(page, {
      categories: [{ id: 'cat-food', name: 'Makan & Minum', kind: 'expense', icon: 'constructor', color: text, isDefault: true, archived: false, order: 0, createdAt: at }],
      transactions: [{ id: 't', type: 'expense', amount: 20_000, categoryId: 'cat-food', walletId: 'wallet-cash', date: '2026-01-02', time: '10:00', note: text, createdAt: at, updatedAt: at }],
      reminders: [
        { id: 'r1', kind: 'bill', refId: 'x', title: text, body: text, dueAt: 1, status: 'active', createdAt: at },
        { id: 'r2', kind: 'budget', refId: 'y', title: 'Budget Makan', body: 'Cek budget', dueAt: 1, status: 'active', link: 'https://example.com/', createdAt: at },
      ],
    })
    await expectBeranda(page)
    await page.getByRole('link', { name: /Pengingat/ }).click()
    await expect(main(page)).toContainText('Budget Makan')
    await expect(main(page).getByRole('link', { name: 'Buka' })).toHaveCount(0)
    await page.goto('/riwayat?periode=semua&q=makan')
    await expect(main(page).getByRole('button', { name: /Makan & Minum/ })).toHaveCount(1)
    await page.goto('/lainnya/kategori')
    await expect(main(page)).toContainText('Makan & Minum')
  })

  test('is shown only in part when it is far too long and on the phone already', async ({ page }) => {
    await page.clock.install({ time: NOON })
    await onboard(page, 100_000)
    const row = { createdAt: NOON.getTime(), updatedAt: NOON.getTime() }
    const template = { type: 'expense', amount: 20_000, categoryId: 'cat-food', walletId: 'long', note: LONG }
    await putOnPhone(page, {
      wallets: [{ id: 'long', name: LONG, type: 'bank', color: '#2563eb', icon: 'landmark', initialBalance: 50_000, initialDate: '2026-12-01', includeInTotal: true, archived: false, order: 5, ...row }],
      categories: [{ id: 'cat-food', name: LONG, kind: 'expense', icon: 'utensils', color: '#dc2626', isDefault: true, archived: false, order: 0, ...row }],
      transactions: [{ id: 'note', ...template, date: '2026-12-29', time: '10:00', ...row }, { id: 'plain', ...template, note: '', date: '2026-12-30', time: '10:00', ...row }],
      recurring: [{ id: 'kos', name: LONG, template, frequency: 'monthly', interval: 1, dayOfMonth: 31, startDate: '2026-12-31', mode: 'confirm', paused: false, ...row }],
      reminders: [{ id: 'r', kind: 'budget', refId: 'x', title: LONG, body: LONG, dueAt: 1, status: 'active', ...row }],
    })
    await expectBeranda(page)
    for (const path of ['/', '/riwayat', '/statistik', '/pengingat', '/lainnya/dompet', '/lainnya/dompet/long', '/lainnya/dompet/long/ubah', '/lainnya/kategori', '/lainnya/rutin', '/lainnya/rutin/kos', '/?edit=note']) {
      await page.goto(path)
      const longest = () =>
        page.evaluate(() => {
          const texts = [...document.querySelectorAll('input')].map((field) => field.value)
          const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
          while (walker.nextNode()) texts.push(walker.currentNode.nodeValue ?? '')
          return Math.max(0, ...texts.filter((text) => text.includes('aא')).map((text) => text.length))
        })
      await expect.poll(longest, path).toBeGreaterThan(0)
      expect(await longest(), path).toBeLessThan(2_500)
    }
  })
})

test('1,500 cards and as many budgets do not hold up Beranda', async ({ page }) => {
  const file = backup()
  const { wallets, categories, budgets, transactions } = file.data
  for (let i = 0; i < 1_500; i++) {
    wallets.push({ id: `card${i}`, name: `Kartu ${i}`, type: 'credit', initialBalance: 0, initialDate: '2026-01-01', statementDay: 1, dueDay: 2 })
    categories.push({ id: `cat${i}`, name: `Kategori ${i}`, kind: 'expense' })
    budgets.push({ id: `budget${i}`, categoryId: `cat${i}`, period: '2026-12', amount: 1_000 })
  }
  for (let i = 0; i < 15_000; i++) transactions.push({ id: `tx${i}`, type: 'expense', amount: 1, categoryId: `cat${i % 1_500}`, walletId: 'wallet-cash', date: '2026-12-30', time: '10:00' })
  // It was more than 100, when each of them went through every transaction by itself.
  expect(await costWith(page, file)).toBeLessThan(MOST)
})

test('15,000 transactions and 500 daily schedules do not hold up "Aman dibelanjakan"', async ({ page }) => {
  const file = backup()
  const { template } = file.data.recurring.find((r) => (r.template as { type: string }).type === 'expense')!
  // The first day of a period, so that there is room to leave for 30 dates of every schedule. Half of the transactions are of today, the others are planned.
  file.data.settings.find(({ key }) => key === 'monthStartDay')!.value = 30
  file.data.recurring = Array.from({ length: 500 }, (_, i) => ({ id: `r${i}`, name: `Jadwal ${i + 1}`, template, frequency: 'daily', interval: 1, startDate: '2026-12-31', mode: 'auto', paused: false, createdAt: 1 }))
  for (let i = 0; i < 15_000; i++) {
    file.data.transactions.push({ id: `tx${i}`, type: 'expense', amount: 1, categoryId: 'cat-food', walletId: 'wallet-cash', date: i % 2 ? '2026-12-30' : `2027-01-${10 + (i % 15)}`, time: '10:00', linkedId: `tx${i + 1}`, createdAt: 1 })
  }
  expect(await costWith(page, file)).toBeLessThan(MOST)
  await page.getByRole('button', { name: /^Aman dibelanjakan/ }).click()
  await expect(page.getByRole('dialog')).toContainText('Jatah hari ini')
  await expect(page.getByRole('dialog').getByRole('listitem').filter({ hasText: /^\d+ lainnya/ })).toHaveText(/^22450 lainnya-Rp/)
})

test('5,000 dates that were marked as paid are not all listed in Transaksi Rutin', async ({ page }) => {
  await page.clock.install({ time: NOON })
  await onboard(page, 100_000)
  const { template } = backup().data.recurring[0]
  await putRows(page, {
    recurring: [{ id: 'r', name: 'Parkir', template, frequency: 'daily', interval: 1, startDate: '2026-12-31', mode: 'auto', paused: false, createdAt: 1 }],
    recurringOccurrences: Array.from({ length: 5_000 }, (_, i) => ({ id: `o${i}`, recurringId: 'r', date: new Date(Date.UTC(2026, 11, 31 + i)).toISOString().slice(0, 10), status: 'skipped', createdAt: 1, updatedAt: 1 })),
  })
  await page.goto('/lainnya/rutin')
  // The next date is the one after all of them.
  await expect(main(page)).toContainText('5001 hari lagi')
  await expect(main(page).getByRole('button', { name: /^Batalkan: Parkir/ })).toHaveCount(50)
})

test.describe('500 daily schedules since 1900', () => {
  const schedules = (over: object): Data[string] => {
    const { template } = backup().data.recurring.find((r) => (r.template as { type: string }).type === 'expense')!
    return Array.from({ length: 500 }, (_, i) => ({ id: `r${i}`, name: `Jadwal ${i + 1}`, template, frequency: 'daily', interval: 1, startDate: '1900-01-01', mode: 'auto', paused: false, createdAt: 1, ...over }))
  }

  test('that say they are up to date do not hold up Beranda', async ({ page }) => {
    const file = backup()
    file.data.recurring = schedules({ lastProcessedDate: '9999-12-31' })
    // It was more than 300, when every day since 1900 was counted.
    expect(await costWith(page, file)).toBeLessThan(MOST)
    await expect(page.getByRole('link', { name: '3450 tagihan lainnya' })).toBeVisible()
  })

  test('that missed every day since then are not recorded, and Beranda says so until it is put right', async ({ page }) => {
    const file = backup()
    file.data.recurring = [...file.data.recurring, ...schedules({}).slice(0, 2)]
    await pickOnNewPhone(page, JSON.stringify(file))
    const note = page.getByText('Transaksi rutin belum dicatat, karena ada 92.778 tanggal yang terlewat. Paling banyak dari jadwal "Jadwal 1", yang mulai 1 Jan 1900.')
    await expect(note).toBeVisible()
    await button(page, 'Ganti data dengan backup').click()
    await expectBeranda(page)
    await expect(main(page)).toContainText('CashRp 575.000BCARp 4.897.500')

    // Pausing them is enough: then "Kos" is recorded after all, for the four months it was behind.
    await note.click()
    await page.getByLabel('Jeda Jadwal 1').click()
    await page.getByLabel('Jeda Jadwal 2').click()
    await button(page, 'Simpan perubahan').click()
    await expect(note).toHaveCount(0)
    await page.goto('/')
    await expect(main(page)).toContainText('CashRp 575.000BCARp 3.297.500')
    await expect(note).toHaveCount(0)
  })
})
