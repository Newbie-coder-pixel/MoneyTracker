import { retranslateBudgetReminders } from '../../db/budgets'
import { syncSeedNames } from '../../db/seed'
import { getLang, setLang, type Lang } from '../../i18n'
import { pushUpdate } from '../../pwa/push'
import { refreshReminders } from '../reminders/refresh'

/**
 * Switches the whole app to another language. The screen follows at once (RootLayout
 * remounts on the change); then the things that were stored as text follow too:
 * the seeded category and wallet names, the open reminders, and the push server's
 * copy of the language, so notifications arrive in it. Each step is independent.
 */
export async function applyLanguage(lang: Lang): Promise<void> {
  if (lang === getLang()) return
  setLang(lang)
  await syncSeedNames().catch((e) => console.error('Renaming defaults failed', e))
  await refreshReminders().catch((e) => console.error('Reminder refresh failed', e))
  await retranslateBudgetReminders().catch((e) => console.error('Budget reminder refresh failed', e))
  await pushUpdate().catch(() => undefined)
}
