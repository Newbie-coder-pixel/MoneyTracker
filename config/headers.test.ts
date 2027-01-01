import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkScriptHashes, headersFor, type VercelConfig } from './headers.ts'

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
const vercel = JSON.parse(read('vercel.json')) as VercelConfig

describe('headersFor', () => {
  it('gives a path the headers of every block that fits it, as Vercel does', () => {
    expect(headersFor('/', vercel)).toMatchObject({ 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': expect.any(String) })
    expect(headersFor('/lainnya/backup', vercel)).toEqual(headersFor('/index.html', vercel))
    expect(headersFor('/index.html', vercel)).not.toHaveProperty('Cache-Control')
    expect(headersFor('/assets/index-abc.js', vercel)).toEqual({ ...headersFor('/', vercel), 'Cache-Control': 'public, max-age=31536000, immutable' })
  })

  it('stops at a pattern that it cannot read the way Vercel does', () => {
    expect(() => headersFor('/', { headers: [{ source: '/:path*', headers: [] }] })).toThrow('/:path*')
  })
})

describe('the security policy', () => {
  const policy = headersFor('/', vercel)['Content-Security-Policy'].split('; ')

  it('allows nothing unless it says so, and then only from the app itself', () => {
    expect(policy).toContain("default-src 'none'")
    // What default-src doesn't cover has to be named.
    expect(policy).toEqual(expect.arrayContaining(["base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"]))
    for (const directive of policy) {
      for (const source of directive.split(' ').slice(1)) expect(source, directive).toMatch(/^'(none|self|sha256-[\w+/]+=)'$/)
    }
  })

  it('has the hash of every script that is written in index.html', () => {
    expect(() => checkScriptHashes(read('index.html'), vercel)).not.toThrow()
  })
})

describe('checkScriptHashes', () => {
  // The hash of `alert(1)`.
  const HASH = "'sha256-bhHHL3z2vDgxUt0W3dWQOrprscmda2Y5pLsLg4GF+pI='"
  const allowing = (hashes: string): VercelConfig => ({
    headers: [{ source: '/(.*)', headers: [{ key: 'Content-Security-Policy', value: `default-src 'none'; script-src 'self' ${hashes}` }] }],
  })
  const page = (scripts: string) => `<!doctype html><html><head>${scripts}</head><body></body></html>`

  it('passes when the page and the policy have the same scripts, whatever comes from a file', () => {
    expect(() => checkScriptHashes(page('<script>alert(1)</script><script type="module" crossorigin src="/assets/index.js"></script>'), allowing(HASH))).not.toThrow()
    expect(() => checkScriptHashes(page('<script type="module" src="/assets/index.js"></script>'), allowing(''))).not.toThrow()
  })

  it('refuses a script that the browser would not run, and says which hash it needs', () => {
    expect(() => checkScriptHashes(page('<script>alert(1)</script>'), allowing(''))).toThrow(HASH)
    expect(() => checkScriptHashes(page('<script>alert(1) </script>'), allowing(HASH))).toThrow(/sha256-(?!bhHHL3z2)/)
    expect(() => checkScriptHashes(page('<script>alert(1)</script>'), { headers: [] })).toThrow(HASH)
  })

  it('refuses a hash that is left over from an older script', () => {
    expect(() => checkScriptHashes(page(''), allowing(HASH))).toThrow(HASH)
  })
})
