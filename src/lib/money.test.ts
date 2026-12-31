import { afterEach, describe, expect, it } from 'vitest'
import { setLang } from '../i18n'
import { LANGS } from '../i18n/lang'
import { addCapped, amountText, applyKeypad, editAmount, formatCompact, formatNumber, formatRupiah, formatSignedRupiah, MAX_AMOUNT, parseAmount } from './money'

afterEach(() => setLang('id'))

describe('formatRupiah', () => {
  it('uses Indonesian grouping', () => {
    expect(formatRupiah(25000)).toBe('Rp 25.000')
    expect(formatRupiah(4250000)).toBe('Rp 4.250.000')
    expect(formatRupiah(0)).toBe('Rp 0')
  })
  it('puts the sign before Rp', () => {
    expect(formatRupiah(-20000)).toBe('-Rp 20.000')
    expect(formatSignedRupiah(6500000)).toBe('+Rp 6.500.000')
  })
})

describe('formatCompact', () => {
  it('abbreviates rb/jt', () => {
    expect(formatCompact(350000)).toBe('350rb')
    expect(formatCompact(1500000)).toBe('1,5jt')
    expect(formatCompact(900)).toBe('900')
  })
})

describe('keypad', () => {
  it('appends digits and 000', () => {
    let amount = 0
    for (const key of ['2', '5', '000'] as const) amount = applyKeypad(amount, key)
    expect(amount).toBe(25000)
  })
  it('backspaces', () => {
    expect(applyKeypad(25000, 'back')).toBe(2500)
    expect(applyKeypad(5, 'back')).toBe(0)
  })
  it('never exceeds the maximum', () => {
    expect(applyKeypad(MAX_AMOUNT, '9')).toBe(MAX_AMOUNT)
    expect(applyKeypad(999_999_999, '000')).toBe(999_999_999_000)
    expect(addCapped(MAX_AMOUNT - 5, 100_000)).toBe(MAX_AMOUNT)
  })
  it('ignores leading zeros', () => {
    expect(applyKeypad(0, '000')).toBe(0)
  })
})

/** The same amount in both notations, with and without what a bank writes around it. */
const WHOLE = ['25.000', '25,000', '25000', 'Rp 25.000', 'Rp25,000', 'Rp. 25.000', 'IDR 25,000', '25.000 IDR', ' 25.000 ', 'Rp\u00a025.000', '\u200e25.000', '25 000', '-Rp 25.000', '+25.000']
/** Decimals that are only zeros are no decimals. */
const ZEROS = ['25.000,00', '25,000.00', '25000,00', '25000.00', 'Rp 25.000,00', 'Rp 25.000,-', '25.000,0', '25.000.00', '25,000,00']
const DECIMALS = ['25.000,50', '25,000.50', '25000,50', '25000.50', 'Rp 25.000,50', '25.000,05', '25.000.50', '2,5', '1.5']
/** No thousands notation starts with a 0, so these are a half and the like. */
const BELOW_ONE = ['0,500', '0.500', '0,025', 'Rp 0.500', '00.500', '025.000', '0 500']
const UNCLEAR = [...BELOW_ONE, '25.0000', '2500.000', '1.234,567', '25.000,000', '25,000.000', '25.', '25.000,', ',50', '.', '25rb', '1,5jt', '25 ribu', '2 x 25.000', '25.000 30.000', '1e5', 'abc', '\uff12\uff15']

describe('parseAmount (FR-1.8)', () => {
  it.each(LANGS)('reads whole amounts in either notation when the app is in $nativeName', ({ code }) => {
    setLang(code)
    for (const text of [...WHOLE, ...ZEROS]) expect(parseAmount(text), text).toBe(25_000)
    for (const text of ['1.234.567', '1,234,567.00', 'Rp 1.234.567,00', '1234567']) expect(parseAmount(text), text).toBe(1_234_567)
    for (const amount of [1, 999, 1_000, 25_000_000, MAX_AMOUNT]) for (const text of [formatNumber(amount), formatRupiah(amount)]) expect(parseAmount(text), text).toBe(amount)
  })

  it('refuses other decimals and whatever can be read in two ways, instead of guessing', () => {
    for (const text of [...DECIMALS, ...UNCLEAR]) expect(parseAmount(text), text).toBeNaN()
  })

  it('is 0 without anything typed, and never more than the most a form takes', () => {
    for (const text of ['', ' ', '0', '0,00']) expect(parseAmount(text), text).toBe(0)
    expect(parseAmount('1.000.000.000.000')).toBe(MAX_AMOUNT)
  })
})

/** An amount field in the hands of a user. Each step gives the amount the form gets. */
function field(amount = 0) {
  let typed: string | null = null
  const shown = () => amountText(amount, typed)
  const edit = (after: string, inputType: string, data: string | null) => {
    const next = editAmount(shown(), after, inputType, data)
    amount = next.amount
    typed = next.typed
    return next
  }
  return {
    shown,
    type: (text: string) => [...text].map((char) => edit(shown() + char, 'insertText', char).amount),
    backspace: () => edit(shown().slice(0, -1), 'deleteContentBackward', null).amount,
    /** Over all that is there. Some browsers say what was pasted, others don't. */
    paste: (text: string, told = true) => edit(text, 'insertFromPaste', told ? text : null),
    leave: () => {
      if (!Number.isNaN(amount)) typed = null
      return shown()
    },
  }
}

describe.each(LANGS)('an amount field when the app is in $nativeName', ({ code }) => {
  const own = (amount: number) => new Intl.NumberFormat(code === 'id' ? 'id-ID' : 'en-GB').format(amount)

  it('groups the digits while they are typed and deleted', () => {
    setLang(code)
    const f = field()
    expect(f.type('25000')).toEqual([2, 25, 250, 2_500, 25_000])
    expect(f.shown()).toBe(own(25_000))
    expect(f.type('00')).toEqual([250_000, 2_500_000])
    expect(f.shown()).toBe(own(2_500_000))
    expect([1, 2, 3, 4, 5, 6, 7].map(f.backspace)).toEqual([250_000, 25_000, 2_500, 250, 25, 2, 0])
    expect(f.shown()).toBe('')
  })

  it('takes an amount that is typed in either notation, also with zeros for decimals', () => {
    setLang(code)
    for (const text of ['25000', '25.000', '25,000', '25.000,00', '25,000.00', '25000,00', '25000.00', 'Rp 25.000,00']) {
      const f = field()
      f.type(text)
      expect(f.leave(), text).toBe(own(25_000))
      expect(f.type('0'), text).toEqual([250_000])
    }
    for (const text of ['1.234.567', '1,234,567', '1234567,00']) {
      const f = field()
      f.type(text)
      expect(f.leave(), text).toBe(own(1_234_567))
    }
  })

  it('refuses decimals that are typed, and is never 100 times too much on the way', () => {
    setLang(code)
    for (const text of ['25.000,50', '25,000.50', '25000,50', '25000.50']) {
      const f = field()
      const amounts = f.type(text)
      expect(amounts.at(-1), text).toBeNaN()
      expect(Math.max(...amounts.filter((n) => !Number.isNaN(n))), text).toBe(25_000)
      // What was typed stays, to be corrected: without the decimals it is an amount again.
      expect(f.leave()).toMatch(/[.,]50$/)
      const back = [f.backspace(), f.backspace(), f.backspace()]
      expect(back, text).toEqual([NaN, NaN, 25_000])
      expect([1, 2, 3, 4, 5].map(f.backspace), text).toEqual([2_500, 250, 25, 2, 0])
    }
    for (const text of ['0,500', '0.500']) {
      const f = field()
      f.paste(text)
      expect([1, 2, 3, 4].map(f.backspace), text).toEqual([NaN, NaN, NaN, 0])
    }
  })

  it('takes a pasted amount in its own format at once, and leaves a refused one as it is', () => {
    setLang(code)
    for (const told of [true, false]) {
      for (const text of [...WHOLE, ...ZEROS]) {
        const f = field(1_000)
        expect(f.paste(text, told), text).toMatchObject({ amount: 25_000 })
        expect(f.shown(), text).toBe(own(25_000))
      }
      for (const text of [...DECIMALS, ...UNCLEAR]) {
        // Over another amount, also one that starts or ends the same.
        for (const before of [0, 25_000, 1_000]) {
          const f = field(before)
          expect(f.paste(text, told), text).toEqual({ amount: NaN, typed: text, finished: true })
          expect(f.leave(), text).toBe(text)
        }
      }
    }
  })

  it('follows an amount that changes from outside', () => {
    setLang(code)
    expect(amountText(5_000, '25.000,50')).toBe(own(5_000))
    expect(amountText(-5_000, null)).toBe(own(5_000))
    expect(amountText(0, '25.000,50')).toBe('')
    expect(amountText(NaN, null)).toBe('')
  })
})
