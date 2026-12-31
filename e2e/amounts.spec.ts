import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { addWallet, button, main, onboard, typeAmount } from './helpers.ts'

// "25.000,50" must never become 2.500.050. Whatever is not a whole amount stays as it was typed or
// pasted, is said to be wrong below the field, and is saved by none of the forms.

const REFUSED = 'Tulis nominal sebagai angka bulat tanpa desimal, misalnya 25.000.'
const REFUSED_EN = 'Write the amount as a whole number without decimals, for example 25,000.'
const WRONG = /2[.,]?500[.,]?050/

/** A real paste over whatever is in the field. */
async function paste(field: Locator, text: string) {
  await field.page().evaluate((copied) => navigator.clipboard.writeText(copied), text)
  await field.selectText()
  await field.press('ControlOrMeta+v')
}
const start = async (page: Page, context: BrowserContext, cash = 1_000_000) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await onboard(page, cash)
}
const amounts = (page: Page) => page.locator('input[inputmode="numeric"]')
/** The message below a field; the forms say the same near their button when it is saved anyway. */
const problem = (page: Page) => page.getByText(REFUSED, { exact: true })

for (const { lang, own, message, save } of [
  { lang: 'id', own: '25.000', message: REFUSED, save: 'Simpan' },
  { lang: 'en', own: '25,000', message: REFUSED_EN, save: 'Save' },
]) {
  test(`amounts are pasted, typed and deleted in either notation when the app is in "${lang}"`, async ({ page, context }) => {
    await start(page, context)
    await page.evaluate((code) => localStorage.setItem('mt-lang', code), lang)
    await page.goto('/lainnya/dompet/wallet-cash/ubah')
    const field = amounts(page).first()
    const said = page.locator('label').getByRole('alert')

    for (const text of ['25.000', '25,000', 'Rp 25.000', '25.000,00', '25,000.00', '25000,00', 'Rp 25.000,00']) {
      await paste(field, text)
      await expect(field, text).toHaveValue(own)
      await expect(said).toHaveCount(0)
      // Digit by digit it is the same amount once the field is left.
      await field.fill('')
      await field.pressSequentially(text)
      await field.blur()
      await expect(field, text).toHaveValue(own)
      await expect(said).toHaveCount(0)
    }

    for (const text of ['25.000,50', '25,000.50']) {
      await field.fill('1000')
      await paste(field, text)
      await expect(field).toHaveValue(text)
      await expect(said).toHaveText(message)
      await expect(field).toHaveAttribute('aria-invalid', 'true')
      // Typed, it is only wrong once the field is left: "25." can still become an amount.
      await field.fill('')
      for (const digit of text) {
        await field.press(digit)
        expect(await field.inputValue()).not.toMatch(WRONG)
        await expect(said).toHaveCount(0)
      }
      await field.blur()
      await expect(field).toHaveValue(text)
      await expect(said).toBeVisible()
      await button(page, save).click()
      // The form says the same near its button, and is still open.
      await expect(page.getByRole('alert').filter({ hasText: message })).toHaveCount(2)
      // Deleting the decimals makes it an amount again, and then digits go one by one. (Playwright itself would start at the first one.)
      await field.evaluate((el: HTMLInputElement) => (el.focus(), el.setSelectionRange(el.value.length, el.value.length)))
      for (let i = 0; i < 3; i++) await field.press('Backspace')
      await expect(field).toHaveValue(/^25[.,]000$/)
      await expect(said).toHaveCount(0)
      await field.press('Backspace')
      await expect(field).toHaveValue(lang === 'id' ? '2.500' : '2,500')
      await field.press('Backspace')
      await expect(field).toHaveValue('250')
    }
    await field.pressSequentially('00')
    await button(page, save).click()
    await expect(main(page)).toContainText(`Rp ${own}`)
  })
}

test('no form saves something that is not an amount', async ({ page, context }) => {
  test.slow()
  await start(page, context)
  await addWallet(page, 'BCA', 500_000)

  // The admin fee of a transfer used to be the easiest one to lose: the transfer would be saved without it.
  await page.goto('/?add=transfer')
  await typeAmount(page, 100_000)
  await page.getByRole('button', { name: /Lanjut/ }).click()
  await paste(page.getByLabel('Biaya admin'), '2.500,75')
  await expect(problem(page)).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Transfer', exact: true }).last().click()
  await expect(page.getByRole('alert')).toHaveCount(2)
  await page.getByLabel('Biaya admin').fill('2.500,00')
  // What the form said when it was saved stays until the next time.
  await expect(problem(page)).toHaveCount(1)
  await page.getByRole('dialog').getByRole('button', { name: 'Transfer', exact: true }).last().click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(main(page)).toContainText('Rp 1.497.500')

  // Sesuaikan saldo.
  await page.goto('/lainnya/dompet/wallet-cash')
  await button(page, 'Sesuaikan').click()
  await paste(amounts(page), '900.000,50')
  await expect(problem(page)).toBeVisible()
  await expect(page.getByRole('dialog')).toContainText('Rp 0')
  await expect(button(page, 'Simpan penyesuaian')).toBeDisabled()

  // A budget.
  await page.goto('/lainnya/budget')
  await button(page, 'Atur total anggaran (opsional)').click()
  await paste(amounts(page), '900.000,50')
  await expect(problem(page)).toBeVisible()
  await expect(button(page, 'Simpan')).toBeDisabled()

  // A schedule, and the amount of one that waits.
  await page.goto('/lainnya/rutin/baru')
  await page.getByPlaceholder('Misal: Kos, Netflix, Cicilan HP').fill('Kos')
  await paste(amounts(page).first(), '900.000,50')
  await button(page, 'Simpan jadwal').click()
  await expect(page.getByRole('alert')).toHaveCount(2)
  await amounts(page).first().fill('900000')
  await page.getByRole('button', { name: /^Kategori/ }).click()
  await page.getByRole('option', { name: 'Tagihan' }).click()
  await button(page, 'Simpan jadwal').click()
  await button(page, 'Ubah nominal').click()
  await paste(amounts(page), '900.000,50')
  await expect(problem(page)).toBeVisible()
  await expect(button(page, 'Catat')).toBeDisabled()

  // The filter of Riwayat.
  await page.goto('/riwayat')
  await page.getByRole('button', { name: /^Filter/ }).click()
  await paste(page.getByLabel('Nominal min.'), '2.500,75')
  await button(page, 'Terapkan').click()
  await expect(page.getByRole('alert')).toHaveCount(2)
  await page.getByLabel('Nominal min.').fill('2.500')
  await button(page, 'Terapkan').click()
  await expect(page).toHaveURL(/min=2500$/)
})

/** The first start of the app, up to the opening balances. */
async function firstBalances(page: Page, context: BrowserContext) {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/')
  await page.getByRole('button', { name: /Mulai/ }).click()
  await page.getByRole('radio', { name: /Tidak tentu/ }).click()
  await page.getByRole('button', { name: /Lanjut ke dompet/ }).click()
  await amounts(page).first().fill('300000')
}

test('the first balances need to be amounts too', async ({ page, context }) => {
  await firstBalances(page, context)
  const next = page.getByRole('button', { name: /Lanjut ke pengingat/ })
  // A screen reader presses the button without leaving the field, which has said nothing yet by then.
  await amounts(page).nth(1).pressSequentially('25,')
  await next.dispatchEvent('click')
  await expect(problem(page)).toHaveCount(1)
  await paste(amounts(page).nth(1), '25.000,50')
  await expect(page.getByText('Rp 300.000')).toBeVisible()
  await next.click()
  await expect(problem(page)).toHaveCount(2)
  await expect(amounts(page).nth(1)).toBeFocused()
  await paste(amounts(page).nth(1), 'Rp 25.000,00')
  await expect(page.getByText('Rp 325.000')).toBeVisible()
  await page.getByRole('button', { name: /Lanjut ke pengingat/ }).click()
  await page.getByRole('button', { name: /Lewati/ }).click()
  await expect(main(page)).toContainText('Rp 325.000')
})

test('a field that was away for a moment is empty, not still wrong', async ({ page, context }) => {
  await firstBalances(page, context)
  await paste(amounts(page).nth(1), '25.000,50')
  await expect(problem(page)).toBeVisible()
  const gopay = page.getByRole('checkbox', { name: 'Tambah E-wallet' })
  await gopay.uncheck()
  await gopay.check()
  await expect(amounts(page).nth(1)).toHaveValue('')
  await expect(problem(page)).toHaveCount(0)
  // Nothing on the screen is wrong, so nothing may hold up the next step.
  await page.getByRole('button', { name: /Lanjut ke pengingat/ }).click()
  await page.getByRole('button', { name: /Lewati/ }).click()
  await expect(main(page)).toContainText('Rp 300.000')
})
