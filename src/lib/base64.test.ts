import { describe, expect, it } from 'vitest'
import { fromBase64Url, toBase64Url } from './base64'

describe('base64url', () => {
  it('round-trips every byte value without padding or URL-unsafe characters', () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, i) => i)
    const text = toBase64Url(bytes)
    expect(text).not.toMatch(/[+/=]/)
    expect(fromBase64Url(text)).toEqual(bytes)
  })

  it('handles lengths that need padding', () => {
    for (const length of [0, 1, 2, 3, 16, 17]) {
      const bytes = Uint8Array.from({ length }, (_, i) => 250 + i)
      expect(fromBase64Url(toBase64Url(bytes))).toEqual(bytes)
    }
  })

  it('accepts an ArrayBuffer', () => {
    expect(toBase64Url(new Uint8Array([251, 255]).buffer)).toBe('-_8')
  })

  it('takes a whole backup at once', () => {
    const bytes = Uint8Array.from({ length: 300_001 }, (_, i) => i % 251)
    expect(fromBase64Url(toBase64Url(bytes))).toEqual(bytes)
  })

  it('refuses other text', () => {
    for (const text of ['a', 'tidak bisa', 'a=b']) expect(() => fromBase64Url(text)).toThrow()
  })
})
