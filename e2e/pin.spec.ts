import { createHash } from 'node:crypto'
import type { Page } from '@playwright/test'
import { addFaceId, allData, button, main, onboard, putRows, setPin, spend, typePin } from './helpers.ts'
import { expect, test } from './test.ts'

const wrongPin = (page: Page) => page.getByText('PIN salah', { exact: true })
const countdown = (page: Page) => page.getByRole('timer')

/** Types a wrong PIN this many times; the last one may be followed by a delay. */
async function typeWrong(page: Page, times: number) {
  for (let i = 0; i < times; i++) {
    await typePin(page, '9999')
    await expect(wrongPin(page)).toBeVisible()
  }
}

test('after five wrong PINs there is a delay, which neither a restart nor the clock of the phone ends', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-30T10:00:00+07:00') })
  await onboard(page, 250_000)
  await setPin(page, '1234')
  await page.reload()
  await typeWrong(page, 4)
  await expect(countdown(page)).toHaveCount(0)
  await typeWrong(page, 1)
  await expect(countdown(page)).toHaveText('Coba lagi dalam 0:30')
  await expect(button(page, '1')).toBeDisabled()
  await expect(button(page, 'OK')).toBeDisabled()

  await page.clock.runFor(10_000)
  await expect(countdown(page)).toHaveText('Coba lagi dalam 0:20')
  await page.reload()
  await expect(countdown(page)).toHaveText(/^Coba lagi dalam 0:(20|19)$/)
  await expect(button(page, '1')).toBeDisabled()

  // A clock that is set forward or back while the app is open changes nothing.
  await page.clock.setSystemTime(new Date('2027-01-05T10:00:00+07:00'))
  await page.clock.runFor(6000)
  await expect(countdown(page)).toHaveText(/^Coba lagi dalam 0:1[34]$/)
  await page.clock.setSystemTime(new Date('2025-12-30T10:00:00+07:00'))
  await page.clock.runFor(6000)
  await expect(countdown(page)).toHaveText(/^Coba lagi dalam 0:0[78]$/)
  // Nor does one that was set back make it start again after a restart.
  await page.reload()
  await expect(countdown(page)).toHaveText(/^Coba lagi dalam 0:(0\d|1[0-4])$/)
  await page.clock.runFor(14_000)
  await expect(countdown(page)).toHaveCount(0)

  // One more wrong one makes it a minute. The right one starts it all over.
  await typeWrong(page, 1)
  await expect(countdown(page)).toHaveText('Coba lagi dalam 1:00')
  await page.clock.runFor(60_000)
  await typePin(page, '1234')
  await expect(page.getByRole('heading', { name: 'Pengaturan' })).toBeVisible()
  await page.reload()
  await typeWrong(page, 4)
  await expect(countdown(page)).toHaveCount(0)
  await typePin(page, '1234')
  await expect(page.getByRole('heading', { name: 'Pengaturan' })).toBeVisible()
})

test('changing or removing the PIN has the same delay as the lock', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-30T10:00:00+07:00') })
  await onboard(page, 250_000)
  await setPin(page, '1234')
  await expect(main(page)).toContainText('PIN hanya mengunci layar aplikasi ini. Data di HP tidak dienkripsi.')
  await button(page, 'Ubah PIN').click()
  await typeWrong(page, 5)
  await expect(countdown(page)).toHaveText('Coba lagi dalam 0:30')
  await button(page, 'Tutup').click()
  await button(page, 'Matikan kunci PIN').click()
  await expect(countdown(page)).toHaveText(/^Coba lagi dalam 0:(30|2\d)$/)
  await expect(button(page, '1')).toBeDisabled()
  await page.reload()
  await expect(countdown(page)).toHaveText(/^Coba lagi dalam 0:(30|2\d)$/)
  await page.clock.runFor(30_000)
  await typePin(page, '1234')

  await button(page, 'Ubah PIN').click()
  await typePin(page, '1234')
  await expect(page.getByText('Masukkan PIN baru (4–6 digit)')).toBeVisible()
  await typePin(page, '2468')
  await typePin(page, '2468')
  await expect(page.getByText('PIN disimpan')).toBeVisible()
  await page.reload()
  await typePin(page, '2468')
  await button(page, 'Matikan kunci PIN').click()
  await typePin(page, '2468')
  await expect(page.getByText('Kunci PIN dimatikan')).toBeVisible()
  await expect(main(page)).toContainText('PIN hanya mengunci layar aplikasi ini. Data di HP tidak dienkripsi.')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Pengaturan' })).toBeVisible()
})

test('Face ID opens the app during a delay, and starts the count again', async ({ page }) => {
  const face = await addFaceId(page)
  await onboard(page, 250_000)
  await setPin(page, '1234')
  await page.getByRole('checkbox', { name: /Face ID/ }).click()
  await expect(page.getByText('Face ID / sidik jari aktif')).toBeVisible()

  // Not recognised at first: the PIN has to do it, and has its delay.
  await face.recognises(false)
  await page.reload()
  await typeWrong(page, 5)
  await expect(countdown(page)).toBeVisible()
  await expect(button(page, '1')).toBeDisabled()
  await face.recognises(true)
  await button(page, 'Buka dengan Face ID / sidik jari').click()
  await expect(page.getByRole('heading', { name: 'Pengaturan' })).toBeVisible()

  await face.recognises(false)
  await page.reload()
  await typeWrong(page, 4)
  await expect(countdown(page)).toHaveCount(0)
})

test('the PIN of an older version still opens the app, and its hash is replaced', async ({ page }) => {
  await onboard(page, 250_000)
  await spend(page, 20_000)
  const stored = async () => ((await allData(page)).settings as { key: string; value: unknown }[]).find(({ key }) => key === 'pinHash')?.value
  // PIN 1234, the way versions before this one stored it.
  const pinHash = createHash('sha256').update('abc:1234').digest('hex')
  await putRows(page, { settings: [{ key: 'pinSalt', value: 'abc' }, { key: 'pinHash', value: pinHash }] })
  await page.reload()
  await typePin(page, '1234')
  await expect(main(page)).toContainText('Transaksi terakhir')
  await expect.poll(stored).toMatch(/^pbkdf2:600000:[0-9a-f]{64}$/)
  await page.reload()
  await typePin(page, '1234')
  await expect(main(page)).toContainText('Transaksi terakhir')
})
