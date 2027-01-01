import type { Page } from '@playwright/test'
import { allData, button, main, onboard, putRows, type Data } from './helpers.ts'
import { expect, test } from './test.ts'

// A phone whose date was once far ahead has its schedules handled up to then. They wait for that date,
// Rutin says so, and one tap lets them go on from today (FR-7.4).

const schedule = (id: string, name: string, over: object = {}) => ({
  id, name, template: { type: 'expense', amount: 5_000, categoryId: 'cat-food', walletId: 'wallet-cash', note: '' }, frequency: 'daily', interval: 1, startDate: '2026-12-30', mode: 'auto', paused: false, createdAt: 1, ...over,
})

/** The date of the phone changes while the app is open, and the app notices. */
async function setDate(page: Page, day: string) {
  await page.clock.setSystemTime(new Date(`${day}T12:00:00+07:00`))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
}
const rows = async (page: Page, table: string) => ((await allData(page)) as Data)[table]
/** The dates on which a schedule recorded something, each as often as it did. */
const recorded = async (page: Page, id: string) => (await rows(page, 'transactions')).filter((tx) => tx.recurringId === id).map((tx) => tx.date).sort()
const handledUpTo = async (page: Page, id: string) => (await rows(page, 'recurring')).find((r) => r.id === id)?.lastProcessedDate
const card = (page: Page, name: string) => main(page).getByRole('listitem').filter({ hasText: name })
const goOn = (page: Page) => button(page, 'Lanjutkan dari hari ini')

async function useApp(page: Page, recurring: Data[string], recurringOccurrences: Data[string] = []) {
  await page.clock.install({ time: new Date('2026-12-30T12:00:00+07:00') })
  await onboard(page, 1_000_000)
  await putRows(page, { recurring, recurringOccurrences })
  await page.goto('/lainnya/rutin')
}

test('a schedule that waits because the date of the phone was ahead says so, and goes on from today after one tap', async ({ page }) => {
  await useApp(page, [schedule('kopi', 'Kopi')])
  await expect.poll(() => recorded(page, 'kopi')).toEqual(['2026-12-30'])

  // Travelling west takes the date back by one day, and that is nothing to worry about.
  await setDate(page, '2026-12-31')
  await expect.poll(() => recorded(page, 'kopi')).toHaveLength(2)
  await setDate(page, '2026-12-30')
  await expect(card(page, 'Kopi')).toContainText('Hari ini')
  await expect(goOn(page)).toHaveCount(0)
  await expect(main(page)).not.toContainText('Menunggu')

  // A wrong date: everything up to then is recorded, and up to then it stays handled.
  await setDate(page, '2027-03-01')
  await expect.poll(() => recorded(page, 'kopi')).toHaveLength(62)
  await setDate(page, '2026-12-30')
  await expect(card(page, 'Kopi')).toContainText('Menunggu sampai 1 Mar 2027, karena tanggal HP ini pernah lebih maju.')
  const box = (await goOn(page).boundingBox())!
  expect(box.height).toBeGreaterThanOrEqual(44)

  const before = await recorded(page, 'kopi')
  await goOn(page).click()
  await expect(page.getByText('Jadwal Kopi berjalan lagi mulai hari ini')).toBeVisible()
  await expect(goOn(page)).toHaveCount(0)
  await expect(main(page)).not.toContainText('Menunggu')
  await expect.poll(() => handledUpTo(page, 'kopi')).toBe('2026-12-30')
  // Nothing twice: not now, and not on the days that were recorded too early.
  for (const day of ['2026-12-31', '2027-01-01']) {
    await setDate(page, day)
    await expect.poll(() => handledUpTo(page, 'kopi')).toBe(day)
  }
  expect(await recorded(page, 'kopi')).toEqual(before)
})

test('the tap records today and the days after it, but none that has an occurrence already, and no other schedule has the note', async ({ page }) => {
  const ahead = { lastProcessedDate: '2027-03-01' }
  await useApp(
    page,
    [
      schedule('kopi', 'Kopi', { ...ahead, startDate: '2026-12-28' }),
      schedule('parkir', 'Parkir', { lastProcessedDate: '2026-12-31' }),
      schedule('kos', 'Kos', { ...ahead, paused: true }),
      schedule('cicilan', 'Cicilan', { ...ahead, startDate: '2026-12-01', endDate: '2026-12-29' }),
    ],
    [{ id: 'o1', recurringId: 'kopi', date: '2026-12-31', status: 'skipped', createdAt: 1, updatedAt: 1 }],
  )
  await expect(card(page, 'Kopi')).toContainText('Menunggu sampai 1 Mar 2027')
  await expect(main(page).getByText('Menunggu sampai')).toHaveCount(1)
  // As soon as the switch is off there is nothing to wait for. It is not stored yet.
  await page.getByRole('checkbox', { name: 'Jeda Kopi' }).uncheck()
  await expect(goOn(page)).toHaveCount(0)
  await button(page, 'Batalkan').click()

  await goOn(page).click()
  await expect.poll(() => recorded(page, 'kopi')).toEqual(['2026-12-30'])
  await setDate(page, '2027-01-01')
  await expect.poll(() => recorded(page, 'kopi')).toEqual(['2026-12-30', '2027-01-01'])
  // The others are as they were, apart from their own new day.
  expect(await recorded(page, 'kos')).toEqual([])
  expect(await recorded(page, 'cicilan')).toEqual([])
  expect(await recorded(page, 'parkir')).toEqual(['2027-01-01'])
})
