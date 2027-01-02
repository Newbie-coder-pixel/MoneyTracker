import type { Locator, Page } from '@playwright/test'
import { button, main, onboard, putRows, reach, typeAmount } from './helpers.ts'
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

for (const width of [320, 360]) {
  test(`"Aman dibelanjakan" and the line below the budget fit a ${width} px wide phone, however much there is`, async ({ page }) => {
    await page.clock.install({ time: new Date('2027-01-02T12:00:00+07:00') })
    await page.setViewportSize({ width, height: 640 })
    await onboard(page, 999_999_999_999)
    const most = { amount: 99_999_999_999, categoryId: 'cat-housing', walletId: 'wallet-cash', note: '' }
    // A name without a space, and one with more words than there is room for.
    const plan = { ...most, id: 'plan', type: 'expense', date: '2027-01-20', time: '10:00', note: 'PembayaranCicilanRumahYangKeduaBelasDanTerakhir', createdAt: 1, updatedAt: 1 }
    const rent = { id: 'kos', name: 'Sewa rumah kontrakan di Jalan Kebon Jeruk bagian belakang', template: { ...most, type: 'expense' }, frequency: 'monthly', interval: 1, dayOfMonth: 5, startDate: '2027-01-05', mode: 'auto', paused: false, createdAt: 1 }
    await putRows(page, {
      budgets: [{ id: 'b1', categoryId: '__total__', period: '2027-01', amount: 999_999_999_999, autoRepeat: true, alerted80: false, alerted100: false }],
      settings: [{ key: 'amountToKeep', value: 99_999_999_999 }],
    })
    const card = page.getByRole('button', { name: /^Aman dibelanjakan/ })
    const sheet = page.getByRole('dialog', { name: 'Aman dibelanjakan' })
    for (const { says, lines, rows } of [
      { says: 'aman sampai 31 Jan', lines: 8, rows: { transactions: [plan], recurring: [rent] } },
      { says: 'Kurang Rp 99.999.999.999 sampai 31 JanUang yang disisihkan terpakai semua', lines: 9, rows: { transactions: [{ ...plan, amount: 999_999_999_999 }] } },
      { says: 'aman sampai 31 Jan', lines: 7, rows: { transactions: [plan], recurring: [{ ...rent, paused: true }] } },
    ]) {
      await putRows(page, rows)
      await page.goto('/')
      await expect(card).toContainText(says)
      await expect(main(page).getByRole('link', { name: /^Sewa dan langganan/ })).toHaveCount(lines === 7 ? 1 : 0)
      // Two texts below the budget, each of them on one line.
      const texts = main(page).getByText(/^Sisa budget per hari/).locator('xpath=..').locator('> span')
      await expect(texts).toHaveCount(2)
      expect(await texts.evaluateAll((all) => all.map((el) => el.getClientRects().length))).toEqual([1, 1])
      expect(await reach(page)).toBe(width)
      await card.click()
      await expect(sheet.getByRole('listitem')).toHaveCount(lines)
      expect(await sheet.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
      // Nothing of a line is cut off or covers its amount, or the button below that.
      for (const line of await sheet.getByRole('listitem').all()) {
        const [text, amount] = await line.locator('> span').all()
        const [left, right] = [(await text.boundingBox())!, (await amount.boundingBox())!]
        expect(left.x + left.width, await line.innerText()).toBeLessThanOrEqual(right.x)
        expect(await text.evaluate((el) => el.scrollWidth - el.clientWidth), await line.innerText()).toBeLessThanOrEqual(0)
      }
      for (const paid of await sheet.getByRole('button', { name: /^Sudah dibayar/ }).all()) expect((await paid.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }
  })

  test(`"Utang piutang" fits a ${width} px wide phone, whatever someone is called and however much is owed`, async ({ page }) => {
    await page.setViewportSize({ width, height: 640 })
    await onboard(page, 1_000_000)
    const person = (id: string, name: string, initialBalance: number) => ({ id, name, type: 'person', color: '#16a34a', icon: 'hand-coins', initialBalance, initialDate: '2026-12-01', includeInTotal: false, payLater: true, archived: false, order: 9, createdAt: 1 })
    await putRows(page, { wallets: [person('words', 'Muhammad Riski Ramadhan Kusumawardhana S', 999_999_999_999), person('word', 'RiskiRamadhanKusumawardhanaSuryaningrat1', -999_999_999_999)] })
    for (const path of ['/', '/lainnya/utang', '/lainnya/utang/words', '/lainnya/utang/word']) {
      await page.goto(path)
      await expect(main(page), path).toContainText('Rp 999.999.999.999')
      expect(await reach(page), path).toBe(width)
    }
    for (const action of await main(page).getByRole('button', { name: /^(Pinjamkan|Terima pembayaran|Pinjam|Bayar utang|Diikhlaskan)$/ }).all()) {
      expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      expect(await action.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    }
    await page.goto('/lainnya/utang/word/ubah')
    await expect(main(page).locator('input[inputmode="numeric"]')).toHaveValue('999.999.999.999')
    expect(await reach(page)).toBe(width)
    // In a list who owes whom is below the name, because both don't fit beside each other.
    await page.goto('/?add=transfer&to_wallet=word')
    await typeAmount(page, 1)
    await button(page, 'Lanjut').click()
    const sheets = page.locator('dialog[open]')
    for (const row of [/^Dari /, /^Ke /]) {
      await page.getByRole('button', { name: row }).click()
      await expect(page.getByRole('option', { name: /^Muhammad/ })).toContainText('berutang ke kamu')
      for (const sheet of await sheets.all()) expect(await sheet.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
      await page.getByRole('button', { name: 'Batal' }).click()
      await expect(page.getByRole('option')).toHaveCount(0)
    }
  })

  test(`the question about the salary and a date that was paid fit a ${width} px wide phone`, async ({ page }) => {
    await page.clock.install({ time: new Date('2027-01-28T12:00:00+07:00') })
    await page.setViewportSize({ width, height: 640 })
    await onboard(page, 1_000_000)
    const salary = { categoryId: 'cat-salary', walletId: 'wallet-cash', note: 'Gaji' }
    await putRows(page, {
      transactions: [{ ...salary, id: 'salary', type: 'income', amount: 8_000_000, date: '2027-01-28', time: '09:00', createdAt: 1, updatedAt: 1 }],
      recurring: [{ id: 'kos', name: 'Sewa rumah kontrakan di Jalan Kebon Jeruk bagian belakang', template: { ...salary, type: 'expense', amount: 99_999_999_999, categoryId: 'cat-housing' }, frequency: 'monthly', interval: 1, dayOfMonth: 30, startDate: '2027-01-30', mode: 'auto', paused: false, createdAt: 1 }],
      recurringOccurrences: [{ id: 'paid', recurringId: 'kos', date: '2027-01-30', status: 'skipped', createdAt: 1, updatedAt: 1 }],
    })
    /** A text and the button beside it, which is as big as a finger needs. */
    const expectBeside = async (text: Locator, control: Locator) => {
      const [left, right] = [(await text.boundingBox())!, (await control.boundingBox())!]
      expect(left.x + left.width).toBeLessThanOrEqual(right.x)
      expect(right.x + right.width).toBeLessThanOrEqual(width)
      expect(Math.min(right.width, right.height)).toBeGreaterThanOrEqual(44)
      // The filters in Rutin may reach further, because they scroll on their own.
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    }
    await page.goto('/')
    await expectBeside(main(page).getByText(/^Gaji sudah masuk/), button(page, 'Tutup'))
    expect((await button(page, 'Mulai periode baru').boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await page.goto('/lainnya/rutin')
    await expectBeside(main(page).getByText('30 Jan sudah dibayar'), page.getByRole('button', { name: /^Batalkan: / }))
  })
}
