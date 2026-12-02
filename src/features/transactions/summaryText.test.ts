import { describe, expect, it } from 'vitest'
import { monthPeriodByKey } from '../../lib/period'
import type { HistoryScope } from './historyScope'
import { summaryText, type SummaryTextInput } from './summaryText'

const rule = 30
const december: HistoryScope = { kind: 'period', period: monthPeriodByKey('2026-11', rule), isCurrent: true, currentKey: '2026-11' }
const base: SummaryTextInput = { scope: december, rule, opening: 0, closing: 100, walletFiltered: false, homeTotal: 100 }

describe('summaryText', () => {
  it('names the opening balance after the previous period, not "Saldo awal"', () => {
    const text = summaryText(base)
    expect(text.openingLabel).toBe('Sisa November 2026')
    expect(text.closingHint).toBe('Sama dengan Saldo total di Beranda')
  })

  it('only claims to match Beranda when it really does', () => {
    expect(summaryText({ ...base, homeTotal: 999 }).closingHint).toBeUndefined()
    expect(summaryText({ ...base, walletFiltered: true }).closingHint).toBeUndefined()
  })

  it('a past period says where its closing balance goes', () => {
    const october: HistoryScope = { kind: 'period', period: monthPeriodByKey('2026-10', rule), isCurrent: false, currentKey: '2026-11' }
    expect(summaryText({ ...base, scope: october }).closingHint).toBe('Jadi sisa awal Desember 2026')
  })

  it('explains a negative leftover as a shortfall the new income covers', () => {
    expect(summaryText({ ...base, opening: -1_355_822 }).openingHint).toBe('Kekurangan periode lalu, ditutup pemasukan periode ini')
    expect(summaryText(base).openingHint).toBe('Saldo di akhir periode sebelumnya')
  })

  it('a custom range names its start date', () => {
    const custom: HistoryScope = { kind: 'custom', from: '2026-11-03', to: '2026-11-10' }
    expect(summaryText({ ...base, scope: custom }).openingLabel).toBe('Saldo sebelum 3 Nov')
  })
})
