type Listener = () => void

function signal() {
  const listeners = new Set<Listener>()
  return {
    on(listener: Listener): () => void {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    emit: () => listeners.forEach((l) => l()),
  }
}

// What the data layer tells the rest of the app, without importing reminder or push code.
const manualSave = signal()
const change = signal()

/** The user entered a new transaction (not a schedule, and not an edit): the server hears "already logged today" (FR-8.3). */
export const onManualTransactionSaved = manualSave.on

/**
 * The user saved, deleted or restored a transaction, or adjusted a balance. Any of these can
 * settle a card bill or open it again, so reminders and the server's due dates follow.
 */
export const onTransactionsChanged = change.on
export const emitTransactionsChanged = change.emit

export function emitManualTransactionSaved(): void {
  manualSave.emit()
  change.emit()
}
