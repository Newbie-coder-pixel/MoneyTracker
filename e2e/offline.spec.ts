import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { preview } from 'vite'
import { button, download, main, onboard, spend } from './helpers.ts'
import { readPdf } from './readPdf.ts'
import { expect, test } from './test.ts'

// The other tests block the service worker, because it would answer with an older build. This one is
// about it, so it has a server of its own for the same build, and that one is switched off halfway.
const PORT = 4174
test.use({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'allow' })

/** Everything that the service worker has put away for later. */
const storedFiles = (page: Page) =>
  page.evaluate(async () => {
    await navigator.serviceWorker.ready
    const stores = await Promise.all((await caches.keys()).map(async (name) => (await caches.open(name)).keys()))
    return stores.flat().map((request) => new URL(request.url).pathname)
  })

test('the first PDF can be made without a connection', async ({ page }) => {
  const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: 'error' })
  try {
    await onboard(page, 250_000)
    await spend(page, 20_000)
    const files = await storedFiles(page)
    expect(files.filter((file) => file.includes('reportPdf'))).toHaveLength(1)
    // What jsPDF only needs to draw HTML or SVG is not part of the app.
    expect(files.filter((file) => /html2canvas|canvg|purify/.test(file))).toEqual([])
  } finally {
    await server.close()
  }
  await expect(fetch(`http://localhost:${PORT}`)).rejects.toThrow()

  // The app is opened anew, so nothing is left in memory either.
  await page.goto('/lainnya/backup')
  await page.getByRole('radio', { name: /PDF/ }).check()
  await button(page, 'Buat laporan PDF').click()
  const report = (await readPdf(new Uint8Array(await readFile(await download(page, 'Unduh'))))).flat()
  expect(report).toEqual(expect.arrayContaining(['Laporan keuangan', 'Rp 230.000', 'Makan & Minum', '-Rp 20.000', 'Halaman 1 dari 1']))
  await page.goto('/')
  await expect(main(page)).toContainText('Saldo totalRp 230.000')
})
