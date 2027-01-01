import { test as base, expect } from '@playwright/test'

/**
 * Playwright's own `test`, for an app that is served with the headers of vercel.json, as the preview
 * does. A test fails when the security policy (PRD §7.1) blocked something, also when nothing on the
 * screen shows it. A test that has something blocked on purpose takes it out of `blocked`.
 */
export const test = base.extend<{ blocked: string[] }>({
  blocked: [
    async ({ context }, use) => {
      const blocked: string[] = []
      await context.exposeFunction('reportBlocked', (what: string) => blocked.push(what))
      await context.addInitScript(() => {
        const { reportBlocked } = window as unknown as { reportBlocked: (what: string) => void }
        document.addEventListener('securitypolicyviolation', (event) => reportBlocked(`${event.effectiveDirective} ${event.blockedURI}`))
      })
      await use(blocked)
      expect(blocked, 'blocked by the security policy').toEqual([])
    },
    { auto: true },
  ],
})

export { expect }
