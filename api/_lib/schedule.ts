/**
 * Pure reminder decisions for the cron job (FR-8.4, FR-8.5). The server stores no
 * financial data: only an anonymous subscription, reminder time, time zone, due
 * dates with generic titles, the display language, and per day what was sent and
 * whether the user logged something.
 */

import { langOf, PUSH_TEXTS, type Lang } from './messages.js'

export interface Due {
  /** YYYY-MM-DD in the user's time zone. */
  date: string
  kind: 'bill' | 'credit'
}

export interface ClientState {
  /** HH:mm local. */
  time: string
  timezone: string
  /** Display language for the texts; missing on registrations from before languages existed (= Indonesian). */
  lang?: Lang
  dues: Due[]
  /**
   * What was done, in registrations of releases before the marks per day (`store.ts`): the date something was
   * last logged, the date of the last daily reminder, and the due reminders that were sent. Each still counts on
   * its own date (`marksFromBefore`), and is not written any more. `sentDues` is stored empty, for a server that
   * is put back to such a release.
   */
  lastLogged?: string
  lastDailySent?: string
  sentDues?: string[]
}

export interface PushMessage {
  kind: 'daily' | 'bill' | 'credit'
  title: string
  body: string
  url: string
  tag: string
  /** Label of the "record now" action on daily reminders, in the user's language. */
  action?: string
}

/** Local date and minutes-since-midnight in a time zone. */
export function localNow(now: Date, timezone: string): { date: string; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00'
  return { date: `${get('year')}-${get('month')}-${get('day')}`, minutes: Number(get('hour')) * 60 + Number(get('minute')) }
}

function minusDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - days)
  return d.toISOString().slice(0, 10)
}

const toMinutes = (time: string) => {
  const [h, m] = time.split(':').map(Number)
  return h * 60 + m
}

/** Due reminders are sent from 08:00 local, never at night. */
const DUE_HOUR_MINUTES = 8 * 60

const DUE_OFFSETS: Record<Due['kind'], number[]> = { bill: [1, 0], credit: [3, 0] }

/** The mark of a day on which the user logged something by hand (FR-8.3). */
export const LOGGED = 'logged'

const DAILY = 'daily:'
/** The time is part of it: a new time brings a reminder today, also when the one of the old time is just being sent. */
export const dailyMark = (time: string) => DAILY + time

/** A reminder, and the mark its day gets once it was sent. */
export interface Reminder {
  mark: string
  message: PushMessage
}

/**
 * The reminders whose time has come today, sent already or not, so that a late run sends late
 * rather than never. Each belongs to one local date, `date`, and is never sent on another one.
 */
export function remindersAt(state: ClientState, now: Date): { date: string; reminders: Reminder[] } {
  const { date, minutes } = localNow(now, state.timezone)
  const reminders: Reminder[] = []
  const text = PUSH_TEXTS[langOf(state.lang)]

  // (a) Daily: at/after the chosen time (FR-8.1a).
  if (minutes >= toMinutes(state.time)) {
    const message: PushMessage = { kind: 'daily', title: 'Money Tracker', body: text.dailyBody, url: '/?add=expense', tag: 'daily', action: text.dailyAction }
    reminders.push({ mark: dailyMark(state.time), message })
  }

  // (b)/(c) Bills H-1 & H, credit cards H-3 & H — generic titles, no amounts (FR-8.5).
  if (minutes >= DUE_HOUR_MINUTES) {
    for (const due of state.dues) {
      for (const offset of DUE_OFFSETS[due.kind]) {
        const mark = `${due.date}:${offset}:${due.kind}`
        // Two bills on one day are one reminder.
        if (minusDays(due.date, offset) !== date || reminders.some((r) => r.mark === mark)) continue
        const title = due.kind === 'bill' ? text.billTitle : text.creditTitle
        const url = due.kind === 'bill' ? '/lainnya/rutin' : '/lainnya/dompet'
        reminders.push({ mark, message: { kind: due.kind, title, body: text.dueBody(offset), url, tag: mark } })
      }
    }
  }
  return { date, reminders }
}

/** Whether the marks of its day settle a reminder: it was sent, or it is the daily one and something was logged. */
export const isSettled = (mark: string, marks: ReadonlySet<string>): boolean => marks.has(mark) || (mark.startsWith(DAILY) && marks.has(LOGGED))

const SENT_DUE = /^(\d{4}-\d{2}-\d{2}):([013]):(?:bill|credit)$/

/** The marks a registration of an older release has for one date. */
export function marksFromBefore(state: ClientState, date: string): string[] {
  const marks = (state.sentDues ?? []).filter((mark) => {
    const [, due, offset] = SENT_DUE.exec(mark) ?? []
    return isValidDate(due) && minusDays(due, Number(offset)) === date
  })
  if (state.lastDailySent === date) marks.push(dailyMark(state.time))
  if (state.lastLogged === date) marks.push(LOGGED)
  return marks
}

/** The dates that are today somewhere on earth, or nearly: yesterday, today and tomorrow in UTC. */
export function datesAround(now: Date): string[] {
  const today = now.toISOString().slice(0, 10)
  return [minusDays(today, 1), today, minusDays(today, -1)]
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

export function isValidTimezone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || tz.length > 64) return false
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

export const isValidTime = (t: unknown): t is string => typeof t === 'string' && TIME.test(t)
/** A date that exists: the calculations with "2026-99-99" would throw, and "2026-02-30" is another day. */
export function isValidDate(d: unknown): d is string {
  if (typeof d !== 'string' || !DATE.test(d)) return false
  const noon = new Date(`${d}T12:00:00Z`)
  return !Number.isNaN(noon.getTime()) && noon.toISOString().startsWith(d)
}

/** Sanitises client-sent dues: known kinds, valid dates, at most 60 entries. */
export function parseDues(input: unknown): Due[] {
  if (!Array.isArray(input)) return []
  return input
    .filter((d): d is Due => !!d && isValidDate((d as Due).date) && ((d as Due).kind === 'bill' || (d as Due).kind === 'credit'))
    .slice(0, 60)
    .map((d) => ({ date: d.date, kind: d.kind }))
}
