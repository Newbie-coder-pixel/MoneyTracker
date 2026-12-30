import { checkBudgets, retranslateBudgetReminders } from '../../db/budgets'
import { processRecurring } from '../../db/recurring'
import { syncSeedNames } from '../../db/seed'
import { todayKey } from '../../lib/dates'
import { syncPushOnOpen } from '../../pwa/push'
import { refreshReminders } from '../reminders/refresh'

/**
 * The daily tasks for data that was just restored or deleted. The data itself is saved by then,
 * so each step stands on its own: one that fails is logged and holds up nothing else.
 */
export async function afterRestore(): Promise<void> {
  const steps = [syncSeedNames, processRecurring, () => checkBudgets([todayKey()]), refreshReminders, retranslateBudgetReminders]
  for (const step of steps) {
    try {
      await step()
    } catch (e) {
      console.error('A step after the restore failed', e)
    }
  }
  // There are other due dates now; re-sync this phone's push registration (FR-8.11).
  void syncPushOnOpen()
}
