import { describe, expect, it } from 'vitest'
import { dailyMark, datesAround, isSettled, isValidDate, isValidTimezone, localNow, LOGGED, marksFromBefore, parseDues, remindersAt, type ClientState } from './schedule'

// 2026-09-30 14:05 UTC = 21:05 in Jakarta (UTC+7).
const at = (iso: string) => new Date(iso)
const base: ClientState = { time: '21:00', timezone: 'Asia/Jakarta', dues: [] }
const messages = (state: ClientState, iso: string) => remindersAt(state, at(iso)).reminders.map((r) => r.message)
const marks = (state: ClientState, iso: string) => remindersAt(state, at(iso)).reminders.map((r) => r.mark)

describe('localNow', () => {
  it('converts to the user time zone', () => {
    expect(localNow(at('2026-09-30T14:05:00Z'), 'Asia/Jakarta')).toEqual({ date: '2026-09-30', minutes: 21 * 60 + 5 })
    expect(localNow(at('2026-09-30T18:30:00Z'), 'Asia/Jakarta').date).toBe('2026-10-01')
  })
})

describe('daily reminder (acceptance)', () => {
  it('belongs to the day from the chosen time on', () => {
    expect(messages(base, '2026-09-30T13:50:00Z')).toEqual([])
    expect(messages(base, '2026-09-30T14:00:00Z')).toMatchObject([{ kind: 'daily', body: 'Sudah catat pengeluaran hari ini?', url: '/?add=expense' }])
    expect(remindersAt(base, at('2026-09-30T16:59:00Z'))).toMatchObject({ date: '2026-09-30', reminders: [{ mark: 'daily:21:00' }] })
    expect(remindersAt(base, at('2026-09-30T17:00:00Z'))).toEqual({ date: '2026-10-01', reminders: [] })
  })

  it('is settled by its own mark or by “logged today”, and a new time isn’t', () => {
    expect(isSettled(dailyMark('21:00'), new Set())).toBe(false)
    expect(isSettled(dailyMark('21:00'), new Set([dailyMark('21:00')]))).toBe(true)
    expect(isSettled(dailyMark('21:00'), new Set([LOGGED]))).toBe(true)
    expect(isSettled(dailyMark('21:30'), new Set([dailyMark('21:00')]))).toBe(false)
  })
})

describe('due reminders', () => {
  const state: ClientState = { ...base, time: '23:59', dues: [{ date: '2026-10-01', kind: 'bill' }, { date: '2026-10-03', kind: 'credit' }] }

  it('bill H-1 and credit H-3 from 08:00, without amounts', () => {
    expect(messages(state, '2026-09-30T00:59:00Z')).toEqual([]) // 07:59 local
    const due = messages(state, '2026-09-30T01:00:00Z')
    expect(due.map((m) => [m.title, m.body])).toEqual([
      ['Tagihan rutin', 'Jatuh tempo besok. Buka aplikasi untuk detailnya.'],
      ['Kartu kredit', 'Jatuh tempo 3 hari lagi. Buka aplikasi untuk detailnya.'],
    ])
    expect(due.some((m) => /\d{3}/.test(m.body))).toBe(false)
  })

  it('on the due day, and not after it', () => {
    expect(messages(state, '2026-10-01T02:00:00Z').map((m) => m.body)).toEqual(['Jatuh tempo hari ini. Buka aplikasi untuk detailnya.'])
    expect(messages(state, '2026-10-02T02:00:00Z')).toEqual([])
  })

  it('two bills on one day are one reminder; “logged today” settles none', () => {
    const twice: ClientState = { ...state, dues: [{ date: '2026-10-01', kind: 'bill' }, { date: '2026-10-01', kind: 'bill' }] }
    expect(marks(twice, '2026-09-30T02:00:00Z')).toEqual(['2026-10-01:1:bill'])
    expect(isSettled('2026-10-01:1:bill', new Set([LOGGED]))).toBe(false)
    expect(isSettled('2026-10-01:0:bill', new Set(['2026-10-01:1:bill']))).toBe(false)
  })
})

describe('registrations of older releases', () => {
  it('have their marks on the date each belongs to', () => {
    const old: ClientState = { ...base, lastDailySent: '2026-09-30', lastLogged: '2026-09-29', sentDues: ['2026-10-01:1:bill', '2026-10-03:3:credit', '2026-10-01:0:bill', 'nonsense', '2026-10-01:7:bill'] }
    expect(marksFromBefore(old, '2026-09-29')).toEqual([LOGGED])
    expect(marksFromBefore(old, '2026-09-30')).toEqual(['2026-10-01:1:bill', '2026-10-03:3:credit', 'daily:21:00'])
    expect(marksFromBefore(old, '2026-10-01')).toEqual(['2026-10-01:0:bill'])
    expect(marksFromBefore(base, '2026-09-30')).toEqual([])
  })
})

describe('dates that are today somewhere', () => {
  it('are at most a day away from the date in UTC', () => {
    expect(datesAround(at('2027-01-01T10:00:00Z'))).toEqual(['2026-12-31', '2027-01-01', '2027-01-02'])
    for (const hour of ['00', '06', '11', '12', '18', '23']) {
      const now = at(`2027-01-01T${hour}:30:00Z`)
      for (const zone of ['Pacific/Kiritimati', 'Etc/GMT+12', 'Asia/Jakarta']) expect(datesAround(now)).toContain(localNow(now, zone).date)
    }
  })
})

describe('language', () => {
  it('sends English texts when the device chose English', () => {
    expect(messages({ ...base, lang: 'en' }, '2026-09-30T14:05:00Z')[0]).toMatchObject({ body: "Have you recorded today's expenses?", action: 'Record now' })
    const dues = messages({ ...base, lang: 'en', time: '23:59', dues: [{ date: '2026-10-01', kind: 'bill' }] }, '2026-09-30T02:00:00Z')
    expect(dues.map((m) => [m.title, m.body])).toEqual([['Recurring bill', 'Due tomorrow. Open the app for details.']])
  })

  it('falls back to Indonesian for registrations without a language', () => {
    expect(messages(base, '2026-09-30T14:05:00Z')[0]).toMatchObject({ action: 'Catat sekarang' })
    expect(messages({ ...base, lang: 'xx' as never }, '2026-09-30T14:05:00Z')[0].body).toBe('Sudah catat pengeluaran hari ini?')
  })
})

describe('input validation', () => {
  it('rejects bad time zones and dues', () => {
    expect(isValidTimezone('Asia/Jakarta')).toBe(true)
    expect(isValidTimezone('Mars/Olympus')).toBe(false)
    expect(parseDues([{ date: '2026-10-01', kind: 'bill', amount: 5 }, { date: 'x', kind: 'bill' }, { date: '2026-10-01', kind: 'hack' }])).toEqual([
      { date: '2026-10-01', kind: 'bill' },
    ])
  })

  it('a date has to exist', () => {
    for (const date of ['2026-10-01', '2028-02-29', '2000-12-31']) expect(isValidDate(date)).toBe(true)
    for (const date of ['2026-99-99', '2026-00-10', '2026-02-30', '2027-02-29', '2026-1-1', '2026-10-01T00:00', 20261001, null]) expect(isValidDate(date)).toBe(false)
  })
})
