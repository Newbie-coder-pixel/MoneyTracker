import { defineConfig, devices } from '@playwright/test'

/**
 * End-to-end tests against the production build (`npm run test:e2e`), served with the headers of
 * vercel.json. The service worker is blocked so every run starts from a clean, network-served app.
 */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // A Mac that is busy with other things needs room: fewer browsers at once and more time per
  // test. No retries here, because they would hide a real problem.
  workers: process.env.CI ? undefined : 2,
  timeout: 60_000,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:4173',
    locale: 'id-ID',
    timezoneId: 'Asia/Jakarta',
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  // Phone-sized Chromium; the app is used on phones.
  projects: [{ name: 'mobile', use: { ...devices['Pixel 7'] } }],
  webServer: {
    command: 'npm run build && npm run preview -- --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
