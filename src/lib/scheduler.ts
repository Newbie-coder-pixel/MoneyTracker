/** The scheduler calls every 15 minutes, so after this long something is wrong with it. */
const LATE_MS = 2 * 60 * 60 * 1000

/** What is known about the scheduler that sends the notifications (FR-8.12). */
export type Scheduler =
  | { state: 'offline' | 'unknown' | 'never' }
  /** `now` is the clock of the server next to its `lastRun`: the one of the phone may be wrong. */
  | { state: 'ran'; lastRun: number; now: number; late: boolean }

/** Reads the answer of the server. What isn't understood is "unknown", which must never look like a scheduler that stopped. */
export function readScheduler(answer: unknown): Scheduler {
  const { lastRun, now } = (answer ?? {}) as { lastRun?: unknown; now?: unknown }
  if (typeof now !== 'number') return { state: 'unknown' }
  if (lastRun === null) return { state: 'never' }
  if (typeof lastRun !== 'number') return { state: 'unknown' }
  return { state: 'ran', lastRun, now, late: now - lastRun >= LATE_MS }
}
