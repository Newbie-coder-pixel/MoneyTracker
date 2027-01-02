import type { Page } from '@playwright/test'
import { addWallet, button, onboard, pickFile, typeAmount } from './helpers.ts'
import { expect, test } from './test.ts'

// An iPhone zooms the page when a field with text smaller than 16 px is tapped, and stays zoomed in.

/** Of each date or time on the screen: how wide it is, and how much of that shows. Its field hides the rest inside itself, where only the developer tools can look. */
async function dateWidths(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  const tools = await page.context().newCDPSession(page)
  await tools.send('DOM.enable')
  const { nodes } = await tools.send('DOM.getFlattenedDocument', { depth: -1, pierce: true })
  const widths = async (part: string) => {
    const found = nodes.filter((node) => node.attributes?.includes(part))
    return Promise.all(found.map(async ({ nodeId }) => (await tools.send('DOM.getBoxModel', { nodeId })).model.width))
  }
  const [full, shown] = [await widths('-webkit-datetime-edit-fields-wrapper'), await widths('-webkit-datetime-edit')]
  await tools.detach()
  return { full, shown }
}

/** Every field on the screen has text of at least 16 px, lies inside the screen, and doesn't touch the one beside it. */
async function expectReadable(page: Page, screen: string, count: number) {
  const fields = page.locator('input:not([type="checkbox"], [type="radio"], [type="file"], [aria-hidden="true"]), select, textarea')
  await expect(fields, screen).toHaveCount(count)
  const found = await fields.evaluateAll((all) =>
    all.map((el) => {
      const box = el.getBoundingClientRect()
      return { label: el.getAttribute('aria-label') ?? el.closest('label')?.textContent ?? el.id, size: parseFloat(getComputedStyle(el).fontSize), left: box.left, right: box.right, top: box.top, bottom: box.bottom, wide: el.scrollWidth - el.clientWidth }
    }),
  )
  const screenWidth = page.viewportSize()!.width
  for (const field of found) {
    expect(field.size, `${screen}: ${field.label}`).toBeGreaterThanOrEqual(16)
    expect(field.left, `${screen}: ${field.label}`).toBeGreaterThanOrEqual(0)
    expect(field.right, `${screen}: ${field.label}`).toBeLessThanOrEqual(screenWidth)
    expect(field.wide, `${screen}: ${field.label} is cut off`).toBeLessThanOrEqual(0)
  }
  for (const a of found) for (const b of found) if (a !== b && a.top < b.bottom && b.top < a.bottom) expect(a.right <= b.left || b.right <= a.left, `${screen}: ${a.label} and ${b.label} overlap`).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth), screen).toBe(screenWidth)
  // The transaction form shows a text of its own, with a transparent field over it for the tap.
  const visible = await page.locator('input[type="date"], input[type="time"]').evaluateAll((all) => all.map((el) => getComputedStyle(el).opacity !== '0'))
  const { full, shown } = await dateWidths(page)
  expect(full, screen).toHaveLength(visible.length)
  for (const [i, width] of full.entries()) if (visible[i]) expect(shown[i], `${screen}: date or time ${i + 1} is cut off`).toBeGreaterThanOrEqual(width)
}

for (const width of [360, 390]) {
  test(`every field has text of at least 16 px and fits a ${width} px wide phone`, async ({ page }) => {
    test.slow()
    await page.setViewportSize({ width, height: 780 })
    await onboard(page, 1_000_000)
    await addWallet(page, 'BCA', 500_000)

    await page.goto('/?add=expense')
    await button(page, 'Lainnya').click()
    await expectReadable(page, 'a new category', 1)
    await button(page, 'Makan & Minum').click()
    await typeAmount(page, 999_999_999_999)
    await page.getByRole('button', { name: /Lanjut/ }).click()
    await expectReadable(page, 'an expense', 3)
    await page.goto('/?add=transfer')
    await typeAmount(page, 100_000)
    await page.getByRole('button', { name: /Lanjut/ }).click()
    await page.getByLabel('Biaya admin').fill('1000000')
    await expectReadable(page, 'a transfer', 4)

    await page.goto('/riwayat')
    await expectReadable(page, 'Riwayat', 1)
    await page.getByRole('button', { name: /^Filter/ }).click()
    await page.getByLabel('Dari tanggal').fill('2026-12-28')
    await page.getByLabel('Sampai tanggal').fill('2026-12-28')
    for (const label of ['Nominal min.', 'Nominal maks.']) await page.getByLabel(label).fill('999999999')
    await expectReadable(page, 'the filter', 5)

    await page.goto('/lainnya/dompet/baru')
    await button(page, 'Kartu kredit').click()
    for (const amount of await page.locator('input[inputmode="numeric"]').all()) await amount.fill('999999999999')
    await expectReadable(page, 'a card', 4)
    await button(page, 'Bank').click()
    await expectReadable(page, 'a wallet', 3)
    await page.goto('/lainnya/utang/baru')
    await page.getByText('Dia berutang ke kamu').click()
    await page.locator('input[inputmode="numeric"]').fill('999999999999')
    await expectReadable(page, 'a person', 3)
    await page.goto('/lainnya/dompet/wallet-cash')
    await button(page, 'Sesuaikan').click()
    await page.locator('input[inputmode="numeric"]').fill('999999999999')
    await expectReadable(page, 'an adjustment', 1)

    await page.goto('/lainnya/budget')
    await button(page, 'Atur total anggaran (opsional)').click()
    await expectReadable(page, 'a budget', 1)

    await page.goto('/')
    await page.getByRole('button', { name: /^Aman dibelanjakan/ }).click()
    await page.getByLabel('Sisihkan').fill('999999999999')
    await expectReadable(page, 'the money to keep', 1)

    await page.goto('/lainnya/rutin/baru')
    await page.getByRole('button', { name: /^Berakhir/ }).click()
    await page.getByRole('option', { name: 'Pada tanggal' }).click()
    await expectReadable(page, 'a schedule', 6)
    await page.getByRole('button', { name: /^Berakhir/ }).click()
    await page.getByRole('option', { name: 'Setelah sejumlah kali' }).click()
    await expectReadable(page, 'a schedule with a count', 6)

    await page.goto('/lainnya/kategori')
    await button(page, 'Makan & Minum').click()
    await expectReadable(page, 'a category', 1)

    await page.goto('/lainnya/pengaturan')
    await button(page, 'Hapus semua data').click()
    await expectReadable(page, 'deleting everything', 1)

    await page.goto('/lainnya/backup')
    await page.getByRole('button', { name: /Backup sekarang/ }).click()
    await button(page, 'Ketik password sendiri').click()
    await pickFile(page, 'e2e/fixtures/backup-2026-12-31-locked.json')
    // One for a new password, one for the password of the file.
    await expectReadable(page, 'a backup', 2)
    await page.goto('/lainnya/backup?from=2026-12-28&to=2026-12-28')
    await expect(page.getByLabel('Dari')).toHaveValue('2026-12-28')
    await expectReadable(page, 'an export', 2)
  })
}

test('the fields of the first screens too', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('/')
  await page.getByRole('button', { name: /Mulai/ }).click()
  await page.getByRole('radio', { name: /Tidak tentu/ }).click()
  await page.getByRole('button', { name: /Lanjut ke dompet/ }).click()
  await page.getByRole('button', { name: /GoPay/ }).click()
  await page.getByRole('option', { name: /tulis sendiri/ }).click()
  for (const amount of await page.locator('input[inputmode="numeric"]').all()) await amount.fill('999999999999')
  await expectReadable(page, 'the first wallets', 4)
})
