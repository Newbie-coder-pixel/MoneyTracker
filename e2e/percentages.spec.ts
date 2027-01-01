import type { Page } from '@playwright/test'
import { main, onboard, putRows } from './helpers.ts'
import { expect, test } from './test.ts'

// Of a budget or a card limit that was used, the app never says "0%", however little it was. Of one that wasn't, it does.

const NOON = new Date('2026-12-30T12:00:00+07:00')
const createdAt = NOON.getTime()
const budget = (id: string, categoryId: string) => ({ id, categoryId, period: '2026-12', amount: 2_000_000, autoRepeat: true, alerted80: false, alerted100: false })
const expense = (id: string, walletId: string, amount: number) => ({ id, type: 'expense', amount, categoryId: 'cat-food', walletId, date: '2026-12-30', time: '10:00', note: '', createdAt, updatedAt: createdAt })

async function useApp(page: Page) {
  await page.clock.install({ time: NOON })
  await onboard(page, 1_000_000)
  await putRows(page, {
    wallets: [{ id: 'card', name: 'Kartu', type: 'credit', color: '#2563eb', icon: 'credit-card', initialBalance: 0, initialDate: '2026-12-01', includeInTotal: true, archived: false, order: 1, createdAt, creditLimit: 5_000_000, statementDay: 20, dueDay: 1 }],
    budgets: [budget('b1', '__total__'), budget('b2', 'cat-food')],
  })
}

/** What Beranda, Budget and the page of the card say. */
async function expectUsed(page: Page, percent: string) {
  await page.goto('/')
  await expect(main(page)).toContainText(`${percent} terpakai · sisa 2 hari`)
  await page.goto('/lainnya/budget')
  await expect(main(page).getByText(`${percent} · Aman`)).toHaveCount(2)
  await page.goto('/lainnya/dompet/card')
  await expect(main(page)).toContainText(`Penggunaan limit${percent}Sisa limit`)
}

test('less than 1% of a budget or a card limit is "<1%", and nothing at all is "0%"', async ({ page }) => {
  await useApp(page)
  await expectUsed(page, '0%')
  await putRows(page, { transactions: [expense('cash', 'wallet-cash', 1_000), expense('card', 'card', 1_000)] })
  await expectUsed(page, '<1%')
  // For a screen reader the bars say so too.
  await page.goto('/lainnya/budget')
  const bars = main(page).getByRole('progressbar')
  await expect(bars).toHaveCount(2)
  for (const bar of await bars.all()) await expect(bar).toHaveAttribute('aria-valuetext', '<1%')

  // From there on they are as they were: a budget rounds down, so that 100% is really all of it.
  await putRows(page, { transactions: [expense('card', 'card', 50_000)] })
  await page.goto('/')
  await expect(main(page)).toContainText('2% terpakai · sisa 2 hari')
  await page.goto('/lainnya/dompet/card')
  await expect(main(page)).toContainText('Penggunaan limit1%Sisa limit')
})
