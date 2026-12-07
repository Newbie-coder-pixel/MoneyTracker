import { showToast } from '../../components/toast'
import type { BudgetAlert } from '../../db/budgets'
import { t } from '../../i18n'
import { showLocalNotification } from '../../pwa/notifications'

/** In-app banner plus, when allowed, a device notification (FR-6.4). */
export function announceBudgetAlerts(alerts: BudgetAlert[]): void {
  const m = t().budget
  for (const alert of alerts) {
    const message = alert.threshold === 100 ? m.alertExceeded(alert.name, alert.total) : m.alertNearly(alert.name, alert.total)
    showToast(message, { tone: alert.threshold === 100 ? 'danger' : 'warning', duration: 5000 })
    void showLocalNotification('Money Tracker', message, '/lainnya/budget')
  }
}
