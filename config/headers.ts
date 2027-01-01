import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'

/** What vercel.json says about headers. */
export interface VercelConfig {
  headers: { source: string; headers: { key: string; value: string }[] }[]
}

/** The headers that Vercel sends with an address. */
export function headersFor(path: string, { headers }: VercelConfig): Record<string, string> {
  const fitting = headers.filter(({ source }) => {
    // Vercel also knows names, as in `/:path*`. Without them a pattern is a regular expression as it is.
    if (source.includes(':')) throw new Error(`vercel.json: write "${source}" without a name, or the preview can't read it.`)
    return new RegExp(`^${source}$`).test(path)
  })
  return Object.fromEntries(fitting.flatMap((block) => block.headers.map(({ key, value }) => [key, value])))
}

const sha256 = (text: string) => createHash('sha256').update(text).digest('base64')

/**
 * Throws unless the security policy has exactly the hashes of the scripts that are written in the
 * page itself. Without its hash a browser doesn't run a script; a hash too many is one of an older script.
 */
export function checkScriptHashes(html: string, config: VercelConfig): void {
  const scripts = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>(.*?)<\/script>/gis)].map(([, script]) => script)
  const needed = scripts.map((script) => `'sha256-${sha256(script)}'`)
  const allowed = headersFor('/index.html', config)['Content-Security-Policy']?.match(/'sha256-[^']*'/g) ?? []
  if (needed.toSorted().join() === allowed.toSorted().join()) return
  throw new Error(`The scripts in index.html don't fit the policy in vercel.json. Its script-src has ${allowed.join(' ') || 'no hash'} and needs ${needed.join(' ') || 'none'}.`)
}

/** Vercel sends the headers of vercel.json with the app. This is what a build and its preview have to do with them. */
export function vercelHeaders(): Plugin {
  let root = ''
  const readConfig = () => JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')) as VercelConfig
  return {
    name: 'vercel-headers',
    apply: (_config, { command, isPreview }) => command === 'build' || !!isPreview,
    configResolved(config) {
      root = config.root
    },
    /**
     * The service worker keeps index.html together with the headers it came with, and only gets it
     * again when the page is another one. So the page says which headers it belongs to.
     */
    transformIndexHtml: () => [{ tag: 'meta', attrs: { name: 'headers', content: sha256(JSON.stringify(headersFor('/index.html', readConfig()))) }, injectTo: 'head' }],
    /** A build whose script would not run is not finished, so it can't go live either. */
    writeBundle({ dir = '' }) {
      checkScriptHashes(readFileSync(join(dir, 'index.html'), 'utf8'), readConfig())
    },
    configurePreviewServer(server) {
      const config = readConfig()
      server.middlewares.use((request, response, next) => {
        for (const [name, value] of Object.entries(headersFor(new URL(request.url ?? '/', 'http://localhost').pathname, config))) response.setHeader(name, value)
        next()
      })
    },
  }
}
