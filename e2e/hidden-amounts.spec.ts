import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { allData, button, download, main, onboard, pickFile, putRows, typeAmount } from './helpers.ts'
import { expect, test } from './test.ts'

// The eye on Beranda hides every amount in the app, but not one that is being typed (FR-4.4).

const NOON = new Date('2026-12-30T12:00:00+07:00')
const createdAt = NOON.getTime()

const wallet = (id: string, name: string, over: object) => ({ id, name, type: 'bank', color: '#2563eb', icon: 'landmark', initialBalance: 0, initialDate: '2026-10-01', includeInTotal: true, archived: false, order: 5, createdAt, ...over })
const transaction = (id: string, type: string, amount: number, date: string, over: object) => ({ id, type, amount, walletId: 'wallet-cash', date, time: '10:00', note: '', createdAt, updatedAt: createdAt, ...over })
const schedule = (id: string, name: string, amount: number, over: object) => ({
  id, name, template: { type: 'expense', amount, categoryId: 'cat-housing', walletId: 'wallet-cash', note: '' }, frequency: 'monthly', interval: 1, paused: false, createdAt, ...over,
})

/** An app with something on every screen that has amounts: a wallet below 0, a card with an older bill, people who owe and are owed, budgets, schedules and reminders. */
async function useApp(page: Page) {
  await page.clock.install({ time: NOON })
  await onboard(page, 1_234_000)
  await putRows(page, {
    wallets: [
      wallet('wallet-cash', 'Cash', { type: 'cash', icon: 'banknote', initialBalance: 1_234_000, order: 0 }),
      wallet('bank', 'Mandiri', { initialBalance: 50_000 }),
      wallet('card', 'Kartu', { type: 'credit', creditLimit: 5_000_000, statementDay: 20, dueDay: 1 }),
      wallet('old', 'Lama', { archived: true }),
      wallet('riski', 'Riski', { type: 'person', includeInTotal: false, initialBalance: 150_000 }),
      wallet('dina', 'Dina', { type: 'person', includeInTotal: false, initialBalance: -75_000 }),
    ],
    transactions: [
      transaction('food', 'expense', 23_456, '2026-12-30', { categoryId: 'cat-food' }),
      transaction('refund', 'refund', 3_210, '2026-12-30', { categoryId: 'cat-food' }),
      transaction('later', 'expense', 54_321, '2026-12-31', { categoryId: 'cat-food' }),
      transaction('salary', 'income', 8_765_432, '2026-12-25', { categoryId: 'cat-salary' }),
      transaction('adjusted', 'adjustment', -4_321, '2026-12-20', {}),
      transaction('moved', 'transfer', 111_222, '2026-12-06', { toWalletId: 'bank' }),
      transaction('fee', 'expense', 2_500, '2026-12-06', { categoryId: 'cat-admin-fee', linkedId: 'moved' }),
      transaction('rent', 'expense', 395_678, '2026-12-05', { categoryId: 'cat-housing', walletId: 'bank' }),
      transaction('shopping', 'expense', 432_100, '2026-11-10', { categoryId: 'cat-groceries', walletId: 'card' }),
      transaction('doctor', 'expense', 210_987, '2026-12-10', { categoryId: 'cat-health', walletId: 'card' }),
      transaction('gift', 'income', 77_000, '2026-11-05', { categoryId: 'cat-gift-income', walletId: 'old' }),
      transaction('game', 'expense', 77_000, '2026-11-06', { categoryId: 'cat-fun', walletId: 'old' }),
    ],
    budgets: [
      { id: 'b1', categoryId: '__total__', period: '2026-12', amount: 5_500_000, autoRepeat: true, alerted80: false, alerted100: false },
      { id: 'b2', categoryId: 'cat-food', period: '2026-12', amount: 750_000, autoRepeat: true, alerted80: false, alerted100: false },
    ],
    recurring: [
      schedule('kos', 'Kos', 1_650_000, { mode: 'confirm', dayOfMonth: 30, startDate: '2026-12-30' }),
      schedule('netflix', 'Netflix', 186_000, { mode: 'auto', dayOfMonth: 31, startDate: '2026-12-31' }),
    ],
  })
  await page.goto('/')
}

/** Every text with an amount that is on the screen, in a field, or only there for a screen reader. */
const amountsOn = (page: Page) =>
  page.evaluate(() => {
    const isAmount = (text: string | null) => /Rp\s*\d|\d{1,3}([.,]\d{3})+|\d(rb|jt)\b/.test((text ?? '').replace('jadi Rp 0 dulu', ''))
    const texts: (string | null)[] = []
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) if (walker.currentNode.parentElement!.checkVisibility()) texts.push(walker.currentNode.nodeValue)
    for (const el of document.body.querySelectorAll('*')) {
      texts.push(...['aria-label', 'aria-valuetext', 'title', 'placeholder', 'alt'].map((name) => el.getAttribute(name)))
      if (el instanceof HTMLInputElement) texts.push(el.value)
    }
    return texts.filter(isAmount)
  })

/** The button says "Tampilkan" as soon as the choice is stored. */
async function close(page: Page) {
  await button(page, 'Sembunyikan nominal').click()
  await expect(button(page, 'Tampilkan nominal')).toBeVisible()
}
const eye = (page: Page) => page.getByRole('button', { name: /^(Tampilkan|Sembunyikan) nominal$/ })
const chart = (page: Page, title: string) => page.locator('section.card').filter({ has: page.getByRole('heading', { name: title }) }).locator('.recharts-surface').first()
const tooltip = (page: Page) => page.locator('.recharts-tooltip-wrapper').filter({ hasText: 'Rp' })

const SCREENS: [string, (page: Page) => Promise<unknown>][] = [
  ['Beranda', (page) => page.goto('/')],
  [
    'the sum behind "Aman dibelanjakan"',
    async (page) => {
      await page.goto('/')
      await page.getByRole('button', { name: /^Aman dibelanjakan/ }).click()
      await expect(page.getByRole('dialog', { name: 'Aman dibelanjakan' })).toBeVisible()
    },
  ],
  ['Riwayat', (page) => page.goto('/riwayat')],
  ['Riwayat with a filter', (page) => page.goto('/riwayat?min=1000&max=9000000')],
  ['Dompet', (page) => page.goto('/lainnya/dompet')],
  ['a wallet below 0', (page) => page.goto('/lainnya/dompet/bank')],
  ['a card', (page) => page.goto('/lainnya/dompet/card')],
  ['Utang piutang', (page) => page.goto('/lainnya/utang')],
  ['someone who owes the user', (page) => page.goto('/lainnya/utang/riski')],
  ['someone the user owes', (page) => page.goto('/lainnya/utang/dina')],
  [
    'what someone is let off',
    async (page) => {
      await page.goto('/lainnya/utang/riski?add=expense&let_off=riski')
      await button(page, 'Sosial & Hadiah').click()
      await expect(page.getByRole('dialog')).toContainText(/Rp (150\.000|••••••)/)
    },
  ],
  ['Budget', (page) => page.goto('/lainnya/budget')],
  ['Rutin', (page) => page.goto('/lainnya/rutin')],
  ['Pengingat', (page) => page.goto('/pengingat')],
  ['an expense', (page) => page.goto('/?edit=food')],
  ['an adjustment', (page) => page.goto('/?edit=adjusted')],
  [
    'the wallets of a transfer',
    async (page) => {
      await page.goto('/?edit=moved')
      await page.getByRole('button', { name: /^Ke\b/ }).click()
      await expect(page.getByRole('option')).toHaveCount(5)
    },
  ],
  [
    'the week in Statistik',
    async (page) => {
      await page.goto('/statistik')
      await chart(page, 'Pengeluaran harian').locator('.recharts-bar-rectangle path').first().click()
      await expect(tooltip(page)).toBeVisible()
      await expect(page.getByRole('link', { name: /Lihat transaksi/ })).toBeVisible()
    },
  ],
  [
    'a slice of the donut in Statistik',
    async (page) => {
      await page.goto('/statistik?view=month')
      const donut = chart(page, 'Pengeluaran per kategori')
      await donut.scrollIntoViewIfNeeded()
      const box = (await donut.boundingBox())!
      await page.touchscreen.tap(box.x + box.width / 2 + 20, box.y + 20)
      await expect(page.getByRole('link', { name: /Lihat transaksi/ })).toBeVisible()
    },
  ],
  ...['Akumulasi pengeluaran', 'Tren 6 bulan'].map((title): (typeof SCREENS)[number] => [
    `the month in Statistik with a tap on "${title}"`,
    async (page) => {
      await page.goto('/statistik?view=month')
      const box = await chart(page, title).boundingBox()
      // On its last day or month.
      await chart(page, title).hover({ position: { x: box!.width - 24, y: box!.height / 2 } })
      await expect(tooltip(page)).toBeVisible()
    },
  ]),
]

test('with the eye closed no screen, sheet or chart has an amount on it', async ({ page }) => {
  test.slow()
  await useApp(page)
  // They have all got amounts, or it would prove nothing.
  for (const [name, show] of SCREENS) {
    await show(page)
    await expect.poll(() => amountsOn(page), name).not.toEqual([])
  }
  await page.goto('/')
  await close(page)
  for (const [name, show] of SCREENS) {
    await show(page)
    await expect(page.getByText('••••').first(), name).toBeVisible()
    // What is still being read from the database gets a moment too.
    await page.waitForTimeout(250)
    expect(await amountsOn(page), name).toEqual([])
  }
  // Whether a balance is below 0 is not said either, of a card neither.
  for (const [path, debt] of [['/lainnya/dompet', 'Utang'], ['/', 'Utang kartu kredit']]) {
    await page.goto(path)
    await expect(main(page)).toContainText('MandiriRp ••••••')
    await expect(main(page)).not.toContainText(debt)
  }
  await button(page, 'Tampilkan nominal').click()
  await expect(main(page)).toContainText('Utang kartu kredit Rp 643.087')
  await page.goto('/lainnya/dompet')
  await expect(main(page)).toContainText('Utang Rp 643.087')
})

test('a 0 has no sign, and with the eye closed it looks like any other amount', async ({ page }) => {
  await page.clock.install({ time: NOON })
  await onboard(page, 1_234_000)
  // An older one, because Statistik has no totals at all before the first transaction.
  await putRows(page, { transactions: [transaction('older', 'expense', 15_000, '2026-11-10', { categoryId: 'cat-food' })] })
  const look = async (day: string, month: string, totals: string) => {
    await page.goto('/')
    await expect(main(page)).toContainText(`Hari ini${day}0 transaksi`)
    await expect(main(page)).toContainText(`Bulan ini${month}`)
    for (const path of ['/riwayat', '/statistik?view=month']) {
      await page.goto(path)
      await expect(main(page), path).toContainText(totals)
    }
  }
  await look('Rp 0', 'Rp 0Masuk 0', 'PemasukanRp 0PengeluaranRp 0')
  await page.goto('/')
  await close(page)
  await look('-Rp ••••••', '-Rp ••••••Masuk +••••', 'Pemasukan+Rp ••••••Pengeluaran-Rp ••••••')
})

test('an amount in a field shows once it is tapped, and is stored as it was when it is not', async ({ page }) => {
  await useApp(page)
  await close(page)
  const field = page.locator('input[inputmode="numeric"]')
  const hidden = async () => {
    await expect(field.first()).toHaveAttribute('placeholder', '••••')
    expect(await amountsOn(page)).toEqual([])
  }

  // Not tapped: saved without a change.
  await page.goto('/lainnya/dompet/bank/ubah')
  await hidden()
  await page.getByPlaceholder('Misal: GoPay, BCA').fill('Bank Mandiri')
  await button(page, 'Simpan').click()
  await expect(page.getByRole('heading', { name: 'Bank Mandiri' })).toBeVisible()
  await page.goto('/lainnya/dompet/bank/ubah')
  await hidden()
  await field.first().click()
  await expect(field.first()).toHaveValue('50.000')
  // What is typed there stays on the screen, also when something else is tapped.
  await field.first().fill('60000')
  await page.getByPlaceholder('Misal: GoPay, BCA').click()
  await expect(field.first()).toHaveValue('60.000')

  // Nor does the button for the minus say that a balance is below 0. It shows the amount before it changes anything.
  await page.goto('/lainnya/dompet/bank')
  await button(page, 'Sesuaikan').click()
  await hidden()
  await page.getByRole('dialog').getByRole('button', { name: 'Tampilkan nominal' }).click()
  await expect(field).toHaveValue('234.456')
  await expect(button(page, 'Jadikan positif')).toBeVisible()

  await putRows(page, { wallets: [wallet('empty', 'Kosong', {})] })
  for (const [path, tap] of [
    // A 0 is an amount too, in the first field of these two.
    ['/lainnya/dompet/empty', 'Sesuaikan'],
    ['/lainnya/dompet/card/ubah', undefined],
    ['/lainnya/rutin/kos', undefined],
    ['/lainnya/budget', 'Ubah total anggaran'],
    // "Sisihkan", which is 0 here.
    ['/', /^Aman dibelanjakan/],
    ['/lainnya/rutin', 'Ubah nominal'],
    ['/riwayat?min=1000&max=9000000', /^Filter/],
  ] as const) {
    await page.goto(path)
    if (tap) await page.getByRole('button', { name: tap }).first().click()
    await hidden()
  }
})

test('the amount of a transaction shows while it is typed, and a stored one only when it is opened', async ({ page }) => {
  await useApp(page)
  await close(page)
  await page.goto('/?add=expense')
  await button(page, 'Makan & Minum').click()
  await typeAmount(page, 987_654)
  await expect(page.getByRole('dialog')).toContainText('Rp 987.654')
  await page.getByRole('button', { name: /Lanjut/ }).click()
  // The last look before it is stored. The balance in the wallet isn't being typed.
  await expect(page.getByRole('button', { name: /^Nominal/ })).toContainText('Rp 987.654')
  expect(await amountsOn(page)).toEqual(['Rp 987.654'])

  await page.goto('/?edit=moved')
  await expect(page.getByRole('button', { name: /^Nominal/ })).toContainText('Rp ••••••')
  await expect(page.getByLabel('Biaya admin')).toHaveAttribute('placeholder', '••••')
  await page.getByLabel('Biaya admin').click()
  await expect(page.getByLabel('Biaya admin')).toHaveValue('2.500')
  expect(await amountsOn(page)).toEqual(['2.500'])
  await page.getByRole('button', { name: /^Nominal/ }).click()
  await expect(page.getByRole('dialog')).toContainText('Rp 111.222')

  // A warning says that a wallet goes below 0, not how far.
  await page.goto('/?edit=rent')
  await page.getByRole('button', { name: /^Nominal/ }).click()
  await typeAmount(page, 0)
  await page.getByRole('button', { name: /Lanjut/ }).click()
  await expect(page.getByText('Saldo Mandiri akan menjadi -Rp ••••••')).toBeVisible()
})

test('a message that comes up has no amount either', async ({ page }) => {
  await useApp(page)
  const remove = async () => {
    await page.goto('/?edit=game')
    await button(page, 'Hapus').click()
  }
  await remove()
  await expect(page.getByText('Saldo dompet Lama yang diarsipkan sekarang Rp 77.000.')).toBeVisible()
  await button(page, 'Urungkan').click()
  await expect.poll(async () => (await allData(page)).transactions).toHaveLength(12)
  await page.goto('/')
  await close(page)
  await remove()
  await expect(page.getByText('Saldo dompet Lama yang diarsipkan sekarang Rp ••••••.')).toBeVisible()
  expect(await amountsOn(page)).toEqual([])
})

test('the preview of a restore has an eye of its own, and the restore opens neither that one nor any other', async ({ page }) => {
  await useApp(page)
  await close(page)
  await page.goto('/lainnya/backup')
  await pickFile(page, 'e2e/fixtures/backup-2026-08-20-with-pin.json')
  await expect(main(page)).toContainText('Saldo totalRp ••••••')
  expect(await amountsOn(page)).toEqual([])
  await button(page, 'Tampilkan nominal').click()
  await expect(main(page)).toContainText('BCARp 3.297.500')
  await page.getByLabel(/untuk melanjutkan/).fill('GANTI')
  await button(page, 'Ganti data dengan backup').click()
  await expect(page.getByRole('heading', { name: 'Transaksi terakhir' })).toBeVisible()

  // The backup is of a phone that had its eye open. Here it was closed, and so it is after a restart.
  for (const start of [() => {}, () => page.reload()]) {
    await start()
    await expect(eye(page)).toHaveAccessibleName('Tampilkan nominal')
    await expect(main(page)).toContainText('BCARp ••••••')
    expect(await amountsOn(page)).toEqual([])
  }
  await page.goto('/lainnya/backup')
  await expect(page.getByText('saldo total Rp ••••••')).toBeVisible()
  await page.getByRole('button', { name: /saldo total/ }).click()
  await expect(page.getByRole('heading', { name: 'Saldo dompet setelahnya' })).toBeVisible()
  expect(await amountsOn(page)).toEqual([])
  await button(page, 'Tampilkan nominal').click()
  await expect(main(page)).toContainText('Mandiri-Rp 234.456')
  // Only in the preview.
  await expect(page.getByText('saldo total Rp ••••••')).toBeVisible()
})

test('a file has all amounts in it, and the export page says so', async ({ page }) => {
  await useApp(page)
  const table = async () => {
    await page.goto('/lainnya/backup?from=2026-12-01&to=2026-12-31')
    await button(page, 'Buat tabel CSV').click()
    return readFile(await download(page, 'Unduh'), 'utf8')
  }
  const note = page.getByText('Nominal sedang disembunyikan di layar, tetapi file tetap berisi semua nominal.')
  const before = await table()
  expect(before).toContain('23456')
  await expect(note).toHaveCount(0)
  await page.goto('/')
  await close(page)
  expect(await table()).toBe(before)
  await expect(note).toBeVisible()

  // A row that can't go in a backup is shown with its date and name, but without its amount.
  await putRows(page, { transactions: [transaction('bad', 'expense', 99_999, '2026-12-30', { note: 'Kopi', time: 'pagi' })] })
  await page.goto('/lainnya/backup')
  await expect(note).toBeVisible()
  await page.getByRole('button', { name: /Backup sekarang/ }).click()
  await expect(page.getByText('30 Des 2026 • Rp •••••• • Kopi')).toBeVisible()
  expect(await amountsOn(page)).toEqual([])
})
