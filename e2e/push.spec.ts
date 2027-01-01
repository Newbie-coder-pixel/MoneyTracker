import type { Page } from '@playwright/test'
import { button, main, onboard, putRows, spend } from './helpers.ts'
import { expect, test } from './test.ts'

// The app and the real server code are tested together in api/_lib/app.test.ts. This is what needs a real
// browser: the screen, its events, and the requests as they go out.

const MINUTE = 60_000
const OLD_ID = '11111111-2222-4333-8444-555555555555'
const NEW_ID = '11111111-2222-4333-8444-666666666666'

type Answer = { status?: number; body: unknown }
interface Server {
  /** What the app sent, without the questions about the scheduler. */
  asked: { path: string; body: Record<string, unknown> }[]
  answer: (path: string) => Answer | 'no connection'
}

/** A phone that gets notifications, and a server that answers what the test wants. */
async function withPush(page: Page): Promise<Server> {
  const server: Server = { asked: [], answer: () => ({ body: { ok: true } }) }
  await page.route('**/api/push/*', async (route) => {
    const path = new URL(route.request().url()).pathname.slice('/api/push/'.length)
    if (path !== 'status') server.asked.push({ path, body: route.request().postDataJSON() as Record<string, unknown> })
    const answer = server.answer(path)
    if (answer === 'no connection') return route.abort('internetdisconnected')
    await route.fulfill({ status: answer.status ?? 200, json: answer.body })
  })
  await page.addInitScript(() => {
    const keys = { p256dh: 'made-up', auth: 'made-up' }
    const subscription = { endpoint: 'https://push.test/phone', toJSON: () => ({ endpoint: 'https://push.test/phone', keys }), unsubscribe: async () => true }
    const registration = { pushManager: { getSubscription: async () => subscription, subscribe: async () => subscription } }
    Object.defineProperty(navigator.serviceWorker, 'getRegistration', { value: async () => registration })
    Object.defineProperty(Notification, 'permission', { value: 'granted' })
    Object.defineProperty(Notification, 'requestPermission', { value: async () => 'granted' })
  })
  await onboard(page, 1_000_000)
  await putRows(page, { settings: [{ key: 'pushEnabled', value: true }, { key: 'pushClientId', value: OLD_ID }, { key: 'pushEndpoint', value: 'https://push.test/phone' }] })
  return server
}

const line = (page: Page, when: string) => main(page).getByText(`Penjadwal terakhir jalan: ${when}`, { exact: true })
const warning = (page: Page) => main(page).getByText(/Pengingat bisa terlambat/)

test('Pengingat says when the scheduler last ran, and warns after 2 hours', async ({ page }) => {
  const server = await withPush(page)
  // Years off: the clock of the phone must not matter.
  const now = Date.UTC(2020, 0, 1)
  let lastRun: number | null = now - 5 * MINUTE
  server.answer = (path) => ({ body: path === 'status' ? { lastRun, now } : { ok: true } })
  await page.goto('/pengingat')
  await expect(line(page, '5 mnt lalu')).toBeVisible()
  await expect(warning(page)).toHaveCount(0)

  lastRun = now - 180 * MINUTE
  await page.reload()
  await expect(line(page, '3 jam lalu')).toBeVisible()
  await expect(warning(page)).toBeVisible()

  lastRun = null
  await page.reload()
  await expect(line(page, 'belum pernah tercatat')).toBeVisible()
  await expect(warning(page)).toHaveCount(0)
})

test('offline, and an answer that says nothing, never look like a scheduler that stopped', async ({ page, context }) => {
  const server = await withPush(page)
  const ran = { body: { lastRun: 0, now: 180 * MINUTE } }
  for (const nothing of [{ status: 404, body: 'Not found' }, { status: 500, body: { error: 'x' } }, { status: 429, body: { error: 'x' } }, { body: ['x'] }, 'no connection'] as const) {
    server.answer = (path) => (path === 'status' ? nothing : { body: { ok: true } })
    await page.goto('/pengingat')
    await expect(line(page, 'belum diketahui')).toBeVisible()
    await expect(warning(page)).toHaveCount(0)
  }

  server.answer = (path) => (path === 'status' ? ran : { body: { ok: true } })
  await page.reload()
  await expect(warning(page)).toBeVisible()
  await context.setOffline(true)
  await expect(line(page, 'tidak bisa dicek saat offline')).toBeVisible()
  await expect(warning(page)).toHaveCount(0)
  await context.setOffline(false)
  await expect(line(page, '3 jam lalu')).toBeVisible()
})

test('a phone without notifications has no line about the scheduler', async ({ page }) => {
  const server = await withPush(page)
  await putRows(page, { settings: [{ key: 'pushEnabled', value: false }] })
  await page.goto('/pengingat')
  await expect(main(page).getByText('Notifikasi: Belum aktif')).toBeVisible()
  await expect(main(page).getByText(/Penjadwal/)).toHaveCount(0)
  server.answer = () => ({ status: 201, body: { pushClientId: NEW_ID } })
  const push = page.getByLabel(/Notifikasi di perangkat/)
  await push.click() // it changes once the server has answered
  await expect(push).toBeChecked()
  await expect(main(page).getByText(/Penjadwal terakhir jalan/)).toBeVisible()
  // Turned on again, so the server hears which phone this was.
  expect(server.asked.find((r) => r.path === 'subscribe')?.body).toMatchObject({ replaceClientId: OLD_ID })
})

test('a server that forgot the phone gets its registration again by itself, and hears that today is logged', async ({ page }) => {
  const server = await withPush(page)
  await spend(page, 25_000)
  server.asked = []
  server.answer = (path) => {
    if (path === 'subscribe') return { status: 201, body: { pushClientId: NEW_ID } }
    return server.asked.some((r) => r.path === 'subscribe') ? { body: { ok: true } } : { status: 404, body: { error: 'Tidak terdaftar' } }
  }
  await page.goto('/')
  await expect.poll(() => server.asked.map((r) => r.path)).toEqual(['update', 'subscribe', 'logged'])
  expect(server.asked[1].body).toMatchObject({ replaceClientId: OLD_ID, time: '21:00', timezone: 'Asia/Jakarta', lang: 'id' })
  expect(server.asked[2].body).toEqual({ pushClientId: NEW_ID, date: await page.evaluate(() => new Intl.DateTimeFormat('en-CA').format()) })
  // Never an amount, whatever is sent.
  expect(JSON.stringify(server.asked)).not.toMatch(/25000|25\.000|1000000/)

  await page.goto('/pengingat')
  await button(page, 'Kirim notifikasi uji').click()
  await expect.poll(() => server.asked.at(-1)).toEqual({ path: 'test', body: { pushClientId: NEW_ID } })
})
