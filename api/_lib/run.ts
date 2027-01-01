import { logError } from './http.js'
import { sendPush } from './push.js'
import { isSettled, marksFromBefore, remindersAt, type Reminder } from './schedule.js'
import { addMark, CALL_TIMEOUT_MS, deleteClient, readClients, reserve, saveLastRun, tidyClients, type ClientRecord, type PushSubscriptionData } from './store.js'

/**
 * cron-job.org stops waiting after 30 seconds, and the function has to start as well: the answer is there before 25.
 * Three calls to the database come before a push (12 s at most), the push takes 8 at most, and its mark 4 more.
 * So what was sent is also stored in time, however slow both are. Another call before the push needs another sum.
 */
const RUN_LIMIT_MS = 24_000
/**
 * How long in a row the scheduler hears that no push was taken. cron-job.org switches a job off after more than
 * 25 failures in a row, and a phone that is refused all day must not cost the others their reminders.
 */
const WARN_MS = 3 * 60 * 60 * 1000

export interface RunResult {
  /** Went through everything it had to do; a push that failed or a registration that can't be read doesn't change that. */
  finished: boolean
  /** There were pushes to send and none was taken. Ends after `WARN_MS`, although they are still tried. */
  warn: boolean
  sent: number
  failed: number
  /** Registrations the push service no longer knows. */
  removed: number
  /** Registrations that can't be read or worked with. */
  broken: number
}

/** What a run has to do for one phone. */
interface Plan {
  id: string
  subscription: PushSubscriptionData
  /** Today where the phone is, and the reminders of it whose time has come. */
  date: string
  open: Reminder[]
}

/** Null when there is something in the registration that can't be worked with: that is no reason to stop a run. */
function planFor(id: string, record: ClientRecord, now: Date): Plan | null {
  try {
    const { date, reminders } = remindersAt(record, now)
    const before = new Set(marksFromBefore(record, date))
    return { id, subscription: record.subscription, date, open: reminders.filter((r) => !isSettled(r.mark, before)) }
  } catch (e) {
    logError('registration not usable', e)
    return null
  }
}

/** Waits for every task, also when one fails; then fails with the first reason. */
async function allOf(tasks: Promise<unknown>[]): Promise<void> {
  const failed = (await Promise.allSettled(tasks)).find((r) => r.status === 'rejected')
  if (failed) throw failed.reason
}

/**
 * One run of the scheduler (FR-8.4): every phone at the same time, so that none waits for another one. A reminder
 * is reserved, sent, and only then marked. What failed has no mark, so the next run of that day tries it again.
 */
export async function sendReminders(): Promise<RunResult> {
  const start = performance.now()
  const result: RunResult = { finished: false, warn: false, sent: 0, failed: 0, removed: 0, broken: 0 }

  async function serve({ id, subscription, date, open }: Plan) {
    if (!open.length) return
    const { reserved, done } = await reserve(id, date, open.map((r) => r.mark))
    const mine = open.filter((r) => reserved.includes(r.mark) && !isSettled(r.mark, done))
    let gone = false
    await allOf(
      mine.map(async ({ mark, message }) => {
        const answer = await sendPush(subscription, message)
        if (answer === 'sent') {
          result.sent++
          await addMark(id, date, mark)
        } else if (answer === 'gone') gone = true
        else result.failed++
      }),
    )
    if (gone) {
      await deleteClient(id)
      result.removed++
    }
  }

  async function run() {
    const stored = await readClients()
    const now = new Date()
    const plans = stored.clients.flatMap(({ id, record }) => (record && planFor(id, record, now)) ?? [])
    result.broken = stored.clients.length - plans.length
    await allOf([tidyClients(stored), ...plans.map(serve)])
    // With less time than this takes, the scheduler would hear that the run did not finish while this says it did.
    if (performance.now() - start > RUN_LIMIT_MS - CALL_TIMEOUT_MS) throw new Error('no time left to store that it finished')
    const noneTaken = result.failed > 0 && !result.sent
    const failingFor = await saveLastRun(Date.now(), noneTaken)
    result.warn = noneTaken && failingFor < WARN_MS
    result.finished = true
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  const timeIsUp = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`not finished after ${RUN_LIMIT_MS} ms`)), RUN_LIMIT_MS)
  })
  try {
    await Promise.race([run(), timeIsUp])
  } catch (e) {
    logError('run not finished', e)
  } finally {
    clearTimeout(timer)
  }
  return { ...result }
}
