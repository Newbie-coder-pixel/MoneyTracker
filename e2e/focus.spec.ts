import type { Locator, Page } from '@playwright/test'
import { button, main, onboard, pickFile, typeAmount } from './helpers.ts'
import { expect, test } from './test.ts'

// One ring says where the focus is: around the whole field, and never with a second one inside or next to it.

/** What shows that this has the focus: the kind of mark, and the text that it is drawn around. */
async function marksOf(page: Page, field: Locator) {
  // On a button the browser only shows it to someone who uses a keyboard.
  await page.keyboard.press('Tab')
  return field.evaluate((el) => {
    const boxes: Element[] = []
    for (let box: Element | null = el; box && !box.matches('main, dialog'); box = box.parentElement) boxes.push(box)
    const look = (focused: HTMLElement) => {
      focused.focus()
      return boxes.map((box) => {
        for (const change of box.getAnimations()) change.finish()
        const { outlineStyle, outlineWidth, borderTopColor, boxShadow } = getComputedStyle(box)
        return { ring: outlineStyle === 'none' ? '0px' : outlineWidth, border: borderTopColor, shadow: boxShadow }
      })
    }
    // Compared with something else that has it: blur() leaves it in a date field.
    const before = look(el.closest('main, dialog')!.querySelector('button')!)
    return look(el as HTMLElement).flatMap((now, i) =>
      (['ring', 'border', 'shadow'] as const).filter((mark) => now[mark] !== before[i][mark]).map((mark) => `${mark} around "${boxes[i].matches('input, textarea') ? '' : boxes[i].textContent!.trim()}"`),
    )
  })
}

test('a field that has the focus has one ring, and an amount has it around its "Rp" as well', async ({ page }) => {
  await onboard(page, 1_000_000)
  const expectOne = async (field: Locator, around = '') => expect.soft(await marksOf(page, field), `${field} on ${page.url()}`).toEqual([`ring around "${around}"`])
  const amount = main(page).locator('input[inputmode="numeric"]')
  const sheet = page.getByRole('dialog')

  await page.goto('/lainnya/dompet/baru')
  await expectOne(page.getByPlaceholder('Misal: GoPay, BCA'))
  await expectOne(amount.first(), 'Rp')
  await expectOne(main(page).locator('input[type="date"]'))
  await button(page, 'Kartu kredit').click()
  await expectOne(amount.nth(1), 'Rp')
  await expectOne(page.getByRole('button', { name: /^Jatuh tempo/ }), 'Tgl 15')

  await page.goto('/lainnya/utang/baru')
  await expectOne(page.getByPlaceholder('Misal: Riski'))
  await page.getByText('Dia berutang ke kamu').click()
  await expectOne(amount, 'Rp')
  await expectOne(main(page).locator('input[type="date"]'))

  await page.goto('/lainnya/rutin/baru')
  await expectOne(amount.first(), 'Rp')
  await expectOne(amount.nth(1))

  await page.goto('/riwayat')
  await expectOne(page.getByRole('searchbox'), 'Cari transaksi')
  await page.getByRole('button', { name: /^Filter/ }).click()
  await expectOne(page.getByLabel('Nominal min.'))

  await page.goto('/?add=transfer')
  await typeAmount(page, 5)
  await sheet.getByRole('button', { name: /^Lanjut/ }).click()
  await expectOne(page.getByLabel('Biaya admin'))
  await expectOne(page.getByRole('textbox', { name: 'Catatan' }))

  await page.goto('/')
  await page.getByRole('button', { name: /^Aman dibelanjakan/ }).click()
  await expectOne(page.getByLabel('Sisihkan'), 'Rp')

  await page.goto('/lainnya/backup')
  await page.getByRole('button', { name: /Backup sekarang/ }).click()
  await button(page, 'Ketik password sendiri').click()
  await expectOne(page.locator('textarea'))
  await pickFile(page, 'e2e/fixtures/backup-2026-12-31-locked.json')
  await expectOne(page.getByLabel('Password file backup'))
})
