import { jsPDF } from 'jspdf'
import { describe, expect, it } from 'vitest'
import { pdfText } from './pdfText'

describe('pdfText (FR-9.8)', () => {
  it('drops emoji and closes the gap they leave', () => {
    expect(pdfText('Makan siang 🍜 bareng tim 👨‍👩‍👧‍👦')).toBe('Makan siang bareng tim')
    expect(pdfText('☕️ Kopi pagi')).toBe('Kopi pagi')
    expect(pdfText('Pulang kampung 🇮🇩, hore 👍🏽!')).toBe('Pulang kampung , hore !')
    expect(pdfText('🎉🎉')).toBe('')
    expect(pdfText('')).toBe('')
  })

  it('leaves the text of everyday alone', () => {
    for (const text of ['Makan & Minum', 'Rp 25.000,00 (50%)', 'café Résumé niño Übung', '“kutip” ‘satu’ – dan — juga…', '€5 £3 ½ kg • 2×3 °C', 'a+b=c; <d> [e] {f} \\ / | ~ ^ `']) expect(pdfText(text)).toBe(text)
  })

  it('writes another character the plain way when there is one', () => {
    expect(pdfText('cafe\u0301')).toBe('café')
    expect(pdfText('Phạm ① ﬁle ＡＢＣ')).toBe('Pham 1 file ABC')
    expect(pdfText('5 − 3 → 2, x ≤ 4, 1⁄3 atau ⅓')).toBe('5 - 3 -> 2, x <= 4, 1/3 atau 1/3')
    expect(pdfText(' satu\u00a0dua\u202ftiga\r\n\tempat\u200b ')).toBe('satu dua tiga empat')
    expect(pdfText('日本 ภาษาไทย')).toBe('')
  })

  // One character that the font doesn't have garbles the whole text it is in.
  it('only leaves characters that a PDF really shows', () => {
    const all = Array.from({ length: 0x3000 }, (_, code) => String.fromCodePoint(code)).filter((char) => pdfText(`x${char}x`) === `x${char}x`)
    expect(all.length).toBeGreaterThan(200)
    for (const char of all) {
      const doc = new jsPDF({ compress: false })
      doc.text(`a${char}b`, 10, 10)
      const file = new TextDecoder('windows-1252').decode(doc.output('arraybuffer'))
      expect(file, char).toContain(`(a${'()\\'.includes(char) ? `\\${char}` : char}b) Tj`)
    }
  })
})
