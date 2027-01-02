import { button, formClosed, main, onboard, typeAmount } from './helpers.ts'
import { expect, test } from './test.ts'

test('switching the language in Pengaturan changes the whole app and survives a reload', async ({ page }) => {
  await onboard(page, 25000)
  await expect(page.getByText('Rp 25.000').first()).toBeVisible()

  await page.goto('/lainnya/pengaturan')
  await page.getByRole('radio', { name: 'English' }).click()
  // Nothing changes until the choice is saved.
  await expect(page.getByRole('heading', { name: 'Pengaturan' })).toBeVisible()
  await page.getByRole('button', { name: 'Simpan perubahan' }).click()
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
  await expect(page.getByText('Changes saved')).toBeVisible()
  await expect(page.getByRole('radio', { name: 'English' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')

  await page.reload()
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
  await page.goBack()
  await page.getByRole('link', { name: 'Home' }).click()
  await expect(page.getByText('Recent transactions')).toBeVisible()
  await expect(page.getByText('Rp 25,000').first()).toBeVisible()

  // Default names follow the language; the Cash wallet is "Cash" in both.
  await page.goto('/lainnya/kategori')
  await expect(page.getByRole('button', { name: 'Food & Drinks', exact: true })).toBeVisible()

  await page.goto('/lainnya/pengaturan')
  await page.getByRole('radio', { name: 'Bahasa Indonesia' }).click()
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('heading', { name: 'Pengaturan' })).toBeVisible()
  await page.goto('/lainnya/kategori')
  await expect(page.getByRole('button', { name: 'Makan & Minum', exact: true })).toBeVisible()
})

test('onboarding can be done in English from the first screen, and so can the first expense', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('radio', { name: 'English' }).click()
  await page.getByRole('button', { name: /Start/ }).click()
  await page.getByRole('radio', { name: /Irregular/ }).click()
  await page.getByRole('button', { name: /Continue to wallets/ }).click()
  await page.getByLabel('Add E-wallet').uncheck()
  await page.getByLabel('Add Bank account').uncheck()
  await page.getByRole('button', { name: /Continue to reminders/ }).click()
  await page.getByRole('button', { name: /Skip/ }).click()
  await expect(page.getByText('Recent transactions')).toBeVisible()

  await button(page, 'Expense').click()
  await button(page, 'Food & Drinks').click()
  await typeAmount(page, 25_000)
  await button(page, 'Next').click()
  await expect(page.getByRole('textbox', { name: 'Note', exact: true })).toHaveAttribute('placeholder', 'Required')
  await button(page, 'Save').click()
  await expect(page.getByRole('alert')).toHaveText('Add a note first.')
  await expect(page.getByRole('group', { name: 'Note suggestions' }).getByRole('button')).toHaveText(['Breakfast', 'Lunch', 'Dinner', 'Coffee', 'Snacks'])
  await button(page, 'Lunch').click()
  await button(page, 'Save').click()
  await formClosed(page)
  await expect(main(page).getByRole('button', { name: /^Lunch/ })).toBeVisible()
})
