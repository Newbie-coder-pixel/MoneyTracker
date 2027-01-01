import type { Page } from '@playwright/test'
import { button, formClosed, main, onboard, putRows, reach, swipe, typeAmount } from './helpers.ts'
import { expect, test } from './test.ts'

test('Statistik Bulanan shows the real wallet balance instead of a selisih', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-03T10:00:00+07:00'))
  await onboard(page, 1_000_000)

  await page.getByRole('button', { name: 'Pemasukan' }).click()
  await page.getByRole('button', { name: 'Gaji', exact: true }).click()
  await typeAmount(page, 500_000)
  await page.getByRole('button', { name: /Lanjut/ }).click()
  await page.getByRole('button', { name: /Simpan/ }).click()
  await formClosed(page)

  await page.getByRole('link', { name: 'Statistik' }).click()
  await page.getByRole('button', { name: 'Bulanan' }).click()
  const main = page.getByRole('main')
  // Same number as Saldo total on Beranda: starting cash + salary.
  await expect(main).toContainText('Sisa saldoRp 1.500.000Saldo dompet sekarang')
  await expect(main).toContainText('Pengeluaran ÷ 3 hari berjalan')
  await expect(main.getByText('Selisih')).toHaveCount(0)
})

const NOON = new Date('2026-12-30T12:00:00+07:00')
type Spending = { name: string; amount: number; over?: object }[]

/** Statistik Bulanan with one expense in each of these categories, which are added when the app has no such id. */
async function openDonut(page: Page, spending: Spending) {
  await page.clock.install({ time: NOON })
  await onboard(page, 1_000_000)
  const createdAt = NOON.getTime()
  await putRows(page, {
    categories: spending.flatMap(({ name }, i) => (name.startsWith('cat-') ? [] : [{ id: `own${i}`, name, kind: 'expense', icon: 'house', color: '#475569', archived: false, order: 90 + i, createdAt }])),
    transactions: spending.map(({ name, amount, over }, i) => ({
      id: `tx${i}`, type: 'expense', amount, categoryId: name.startsWith('cat-') ? name : `own${i}`, walletId: 'wallet-cash', date: '2026-12-29', time: '10:00', note: '', createdAt, updatedAt: createdAt, ...over,
    })),
  })
  await page.goto('/statistik?view=month')
  await expect(donut(page)).toBeVisible()
}

const breakdown = (page: Page) => page.locator('section.card').filter({ has: page.getByRole('heading', { name: 'Pengeluaran per kategori' }) })
const donut = (page: Page) => breakdown(page).locator('.recharts-surface')
/** The row below the donut. What the list has are buttons. */
const row = (page: Page) => breakdown(page).getByRole('link')
/** How far the list is below the top of the donut. A tap on a slice doesn't move it. */
const listAt = (page: Page) =>
  breakdown(page).evaluate((card) => Math.round(card.querySelector('ul')!.getBoundingClientRect().top - card.querySelector('.recharts-surface')!.getBoundingClientRect().top))

/** A tap in the middle of a slice. The slices have these amounts, clockwise from the top. */
async function tapSlice(page: Page, index: number, amounts: number[]) {
  await donut(page).evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const sum = (part: number[]) => part.reduce((a, b) => a + b, 0)
  const angle = ((sum(amounts.slice(0, index)) + amounts[index] / 2) / sum(amounts)) * 2 * Math.PI
  const box = (await donut(page).boundingBox())!
  const radius = (Math.min(box.width, box.height) / 2) * 0.82
  await page.touchscreen.tap(box.x + box.width / 2 + radius * Math.sin(angle), box.y + box.height / 2 - radius * Math.cos(angle))
}

// The three smallest are together in the last slice. A refund is part of the first.
const EIGHT: Spending = [
  { name: 'cat-food', amount: 420_000 },
  { name: 'cat-housing', amount: 250_000 },
  { name: 'cat-transport', amount: 150_000 },
  { name: 'cat-fun', amount: 100_000 },
  { name: 'cat-health', amount: 50_000 },
  { name: 'cat-bills', amount: 30_000 },
  { name: 'cat-groceries', amount: 15_000 },
  { name: 'cat-education', amount: 5_000 },
  { name: 'cat-food', amount: 20_000, over: { type: 'refund' } },
]
const SLICES = [400_000, 250_000, 150_000, 100_000, 50_000, 50_000]

test('a tap on a slice of the donut says what it is, and the row below it opens exactly its transactions', async ({ page }) => {
  await openDonut(page, EIGHT)
  const card = breakdown(page)
  const total = 'TotalRp 1jtDesember'
  await expect(card).toContainText(total)
  await expect(row(page)).toHaveCount(0)

  await tapSlice(page, 0, SLICES)
  await expect(card).toContainText('Makan & MinumRp 400rb40% dari total')
  await expect(card).not.toContainText(total)
  await expect(row(page)).toHaveText('Makan & MinumRp 400.000Lihat transaksi')
  await tapSlice(page, 1, SLICES)
  await expect(card).toContainText('Tempat TinggalRp 250rb25% dari total')
  // The same one again.
  await tapSlice(page, 1, SLICES)
  await expect(card).toContainText(total)
  await expect(row(page)).toHaveCount(0)

  // The categories that are one slice together are opened together, and nothing else with them.
  await tapSlice(page, 5, SLICES)
  await expect(card).toContainText('Kategori lainRp 50rb5% dari total')
  await row(page).click()
  await expect(page.getByRole('heading', { name: 'Riwayat' })).toBeVisible()
  await expect(main(page)).toContainText('3 kategori')
  await expect(main(page)).toContainText('Pengeluaran-Rp 50.000')
  await expect(main(page).getByRole('listitem')).toHaveText([/Tagihan & Utilitas/, /Belanja Harian/, /Pendidikan/])
})

// The chart takes two seconds to draw itself, and puts new slices on the screen in every frame of that.
test('no tap is lost while the donut is still coming in', async ({ page }) => {
  await openDonut(page, EIGHT)
  for (const wait of [0, 200, 500, 800, 1_100]) {
    await page.goto('/statistik?view=month')
    await expect(donut(page)).toBeVisible()
    await page.clock.runFor(wait)
    await tapSlice(page, 0, SLICES)
    await expect(breakdown(page), `after ${wait} ms`).toContainText('Makan & MinumRp 400rb40% dari total')
    await tapSlice(page, 2, SLICES)
    await expect(breakdown(page), `after ${wait} ms`).toContainText('TransportasiRp 150rb15% dari total')
  }
})

test('a tap next to the donut, or in its middle, gives the total back, and a finger that scrolls does not', async ({ page }) => {
  await openDonut(page, EIGHT)
  const card = breakdown(page)
  const picked = 'TransportasiRp 150rb15% dari total'
  for (const clear of [
    () => card.getByRole('heading').tap(),
    () => card.getByText('8 kategori').tap(),
    async () => {
      const box = (await donut(page).boundingBox())!
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    },
  ]) {
    await tapSlice(page, 2, SLICES)
    await expect(card).toContainText(picked)
    await swipe(page, { x: 40, y: 500 }, { up: 60 })
    await expect(card).toContainText(picked)
    await clear()
    await expect(card).toContainText('TotalRp 1jtDesember')
    await expect(row(page)).toHaveCount(0)
  }
})

test('a screen reader gets every slice of the donut, also the one with several categories, and no amount with the eye closed', async ({ page }) => {
  await openDonut(page, EIGHT)
  const picture = breakdown(page).getByRole('img', { name: /^Pengeluaran/ })
  await expect(picture).toHaveAccessibleName(
    'Pengeluaran per kategori: Makan & Minum 40%, Rp 400.000; Tempat Tinggal 25%, Rp 250.000; Transportasi 15%, Rp 150.000; Hiburan & Langganan 10%, Rp 100.000; Kesehatan 5%, Rp 50.000; Kategori lain 5%, Rp 50.000',
  )
  // Nothing to stop at with a keyboard that does nothing. The list below has a button for every category.
  await expect(picture.locator('[tabindex="0"]')).toHaveCount(0)
  await expect(breakdown(page).getByRole('button')).toHaveCount(8)

  await page.goto('/')
  await button(page, 'Sembunyikan nominal').click()
  await expect(button(page, 'Tampilkan nominal')).toBeVisible()
  await page.goto('/statistik?view=month')
  await expect(picture).toHaveAccessibleName(/^Pengeluaran per kategori: Makan & Minum 40%, Rp ••••••; .*; Kategori lain 5%, Rp ••••••$/)
  await tapSlice(page, 0, SLICES)
  await expect(breakdown(page)).toContainText('Makan & MinumRp ••••40% dari total')
  await expect(row(page)).toHaveText('Makan & MinumRp ••••••Lihat transaksi')
})

// Data of an older version can have an expense without a category. Riwayat has no filter for that one.
test('what Riwayat cannot show exactly has no row, and its button in the list is off', async ({ page }) => {
  const bare = { name: 'cat-food', over: { categoryId: undefined } }
  await openDonut(page, [{ ...bare, amount: 300_000 }, { name: 'cat-fun', amount: 100_000 }])
  const at = await listAt(page)
  await tapSlice(page, 0, [300_000, 100_000])
  await expect(breakdown(page)).toContainText('KategoriRp 300rb75% dari total')
  await expect(row(page)).toHaveCount(0)
  expect(await listAt(page)).toBe(at)
  await expect(breakdown(page).getByRole('button')).toHaveText([/^Kategori/, /^Hiburan/])
  await expect(breakdown(page).getByRole('button').first()).toBeDisabled()

  // Nor has a slice with several categories, when that is one of them.
  await putRows(page, { transactions: EIGHT.map(({ name, amount, over }, i) => ({ id: `tx${i}`, type: 'expense', amount, categoryId: name === 'cat-education' ? undefined : name, walletId: 'wallet-cash', date: '2026-12-29', time: '10:00', note: '', createdAt: 1, updatedAt: 1, ...over })) })
  await page.goto('/statistik?view=month')
  await tapSlice(page, 5, SLICES)
  await expect(breakdown(page)).toContainText('Kategori lainRp 50rb5% dari total')
  await expect(row(page)).toHaveCount(0)
})

for (const width of [320, 412]) {
  test(`a long name stays inside the ring on a ${width} px wide phone, with the eye open and closed`, async ({ page }) => {
    await page.setViewportSize({ width, height: 640 })
    const amounts = [999_999_999_999, 888_888_888_888, 777_777_777_777, 666_666_666_666]
    // As long as the form takes, with and without spaces, and as long as a restored file may have it.
    await openDonut(page, ['Perlengkapan Rumah Tangga Kami', 'Wwwwwwwwwwwwwwwwwwwwwwwwwwwwww', 'W W W W W W W W W W W W W W W ', 'Mm'.repeat(100)].map((name, i) => ({ name, amount: amounts[i] })))
    const look = async () => {
      const at = await listAt(page)
      for (const i of amounts.keys()) {
        await tapSlice(page, i, amounts)
        await expect(row(page)).toBeVisible()
        expect(await textOverRing(page), `slice ${i}`).toEqual([])
        expect(await reach(page), `slice ${i}`).toBe(width)
        expect(await listAt(page), `slice ${i}`).toBe(at)
      }
    }
    await look()
    await page.goto('/')
    await button(page, 'Sembunyikan nominal').click()
    await expect(button(page, 'Tampilkan nominal')).toBeVisible()
    await page.goto('/statistik?view=month')
    await look()
  })
}

/** The texts on the donut that are not completely inside its ring. */
async function textOverRing(page: Page) {
  const slice = donut(page).locator('.recharts-pie-sector path').first()
  await expect(slice).toBeAttached()
  // The hole is what the slices leave free: the second arc of each one has its radius.
  const hole = Number(/L[^A]*A ?([\d.]+)/.exec((await slice.getAttribute('d'))!)![1])
  return donut(page).evaluate((chart, radius) => {
    const all = chart.getBoundingClientRect()
    const texts: string[] = []
    const walker = document.createTreeWalker(chart.closest('section')!, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const range = document.createRange()
      range.selectNodeContents(walker.currentNode)
      const box = walker.currentNode.parentElement!.getBoundingClientRect()
      for (const line of range.getClientRects()) {
        // A line that was cut off is still there, outside its box.
        const [left, right, top, bottom] = [Math.max(line.left, box.left), Math.min(line.right, box.right), Math.max(line.top, box.top), Math.min(line.bottom, box.bottom)]
        if (right <= left || bottom <= top || bottom < all.top || top > all.bottom) continue
        const corners = [left, right].flatMap((x) => [top, bottom].map((y) => Math.hypot(x - all.left - all.width / 2, y - all.top - all.height / 2)))
        if (Math.max(...corners) > radius) texts.push(walker.currentNode.nodeValue!)
      }
    }
    return texts
  }, hole)
}
