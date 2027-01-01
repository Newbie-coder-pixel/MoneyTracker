import type { Locator, Page } from '@playwright/test'
import { button, onboard, reach } from './helpers.ts'
import { expect, test } from './test.ts'

/** Icons keep their 16 px, labels stay on one line with some room beside them, and the row fits its container. */
async function expectToFit(buttons: Locator, count: number) {
  await expect(buttons).toHaveCount(count)
  await buttons.page().evaluate(() => document.fonts.ready)
  const boxes = await buttons.evaluateAll((all) =>
    all.map((button) => {
      const outer = button.getBoundingClientRect()
      const icon = button.querySelector('svg')!.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents([...button.childNodes].findLast((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim())!)
      const row = button.parentElement!.getBoundingClientRect()
      return {
        label: button.textContent!.trim(),
        icon: [Math.round(icon.width), Math.round(icon.height)],
        lines: range.getClientRects().length,
        roomBeside: Math.min(icon.left - outer.left, outer.right - range.getBoundingClientRect().right) >= 6,
        insideRow: outer.left >= row.left - 0.5 && outer.right <= row.right + 0.5,
      }
    }),
  )
  for (const box of boxes) expect(box).toEqual({ label: box.label, icon: [16, 16], lines: 1, roomBeside: true, insideRow: true })
}

const quickActions = (page: Page) => page.getByRole('main').getByRole('button', { name: /^(Pemasukan|Pengeluaran|Transfer)$/ })
const waitingButtons = (page: Page) => page.getByRole('main').getByRole('button', { name: /^(Catat|Ubah nominal|Batal|Lewati)$/ })

/** A schedule due today, waiting for "Catat"; ends on Transaksi Rutin. */
async function addWaitingSchedule(page: Page) {
  await page.goto('/lainnya/rutin/baru')
  await page.getByPlaceholder('Misal: Kos, Netflix, Cicilan HP').fill('Kos')
  await page.locator('input[inputmode="numeric"]').first().fill('400000')
  await page.getByRole('button', { name: /^Kategori/ }).click()
  await page.getByRole('option', { name: 'Tagihan' }).click()
  await page.getByRole('button', { name: 'Simpan jadwal' }).click()
  await expect(waitingButtons(page)).toHaveCount(3)
}

for (const width of [360, 390]) {
  test(`the quick actions and the buttons of a waiting schedule fit a ${width} px wide phone`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 })
    await onboard(page, 1_000_000)
    await expectToFit(quickActions(page), 3)
    await addWaitingSchedule(page)
    await expectToFit(waitingButtons(page), 3)
    await page.getByRole('button', { name: 'Ubah nominal' }).click()
    await expect(page.getByRole('button', { name: 'Batal' })).toBeVisible()
    await expectToFit(waitingButtons(page), 3)
  })
}

for (const width of [320, 360]) {
  test(`the button for a minus is as wide as a finger needs on a ${width} px wide phone`, async ({ page }) => {
    await page.setViewportSize({ width, height: 640 })
    await onboard(page, 1_000_000)
    const minus = button(page, 'Jadikan negatif')
    const expectRoom = async () => {
      const box = (await minus.boundingBox())!
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
      // Nothing is pushed out of the screen for it, nor out of the sheet.
      expect(await reach(page)).toBe(width)
      for (const sheet of await page.locator('dialog[open]').all()) expect(await sheet.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    }
    await page.goto('/lainnya/dompet/baru')
    await expectRoom()
    await page.goto('/lainnya/dompet/wallet-cash')
    await button(page, 'Sesuaikan').click()
    await expectRoom()
    // The longest amount there is still fits beside it.
    await page.getByRole('dialog').locator('input[inputmode="numeric"]').fill('999999999999')
    await expectRoom()
  })
}

test('on a 320 px wide phone both rows stay inside the screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await onboard(page, 1_000_000)
  // The page itself must not get wider than the screen, and every label is there in full.
  const width = () => page.evaluate(() => document.documentElement.scrollWidth)
  await expect(quickActions(page)).toHaveText(['Pemasukan', 'Pengeluaran', 'Transfer'])
  expect(await width()).toBe(320)
  await addWaitingSchedule(page)
  await expect(waitingButtons(page)).toHaveText(['Catat', 'Ubah nominal', 'Lewati'])
  const card = (await page.locator('.card').first().boundingBox())!
  const last = (await waitingButtons(page).last().boundingBox())!
  expect(last.x + last.width).toBeLessThan(card.x + card.width)
  expect(await width()).toBe(320)
})
