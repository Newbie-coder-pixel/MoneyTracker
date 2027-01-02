/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { vercelHeaders } from './config/headers.ts'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    vercelHeaders(),
    {
      // The font is only discovered after the CSS has loaded (HTML → CSS → font, PageSpeed
      // "network dependency tree"); preloading the Latin subset fetches it alongside the CSS.
      name: 'preload-latin-font',
      apply: 'build',
      transformIndexHtml: {
        order: 'post',
        handler(_html, ctx) {
          const font = Object.keys(ctx.bundle ?? {}).find((n) => /plus-jakarta-sans-latin-wght-normal-.*\.woff2$/.test(n))
          return font ? [{ tag: 'link', attrs: { rel: 'preload', href: `/${font}`, as: 'font', type: 'font/woff2', crossorigin: true }, injectTo: 'head' }] : []
        },
      },
    },
    VitePWA({
      // Own service worker (src/sw/sw.ts) for push + notification clicks (FR-8).
      strategies: 'injectManifest',
      srcDir: 'src/sw',
      filename: 'sw.ts',
      // New versions wait for the "Muat ulang" banner instead of reloading mid-entry (FR-10.6).
      registerType: 'prompt',
      injectRegister: false,
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
      },
      includeAssets: ['favicon.svg', 'apple-touch-icon-180x180.png', 'badge-96x96.png'],
      manifest: {
        name: 'Money Tracker',
        short_name: 'Money Tracker',
        description: 'Catat pemasukan dan pengeluaran harian, tanpa login.',
        lang: 'id',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        theme_color: '#f6f3ec',
        background_color: '#f6f3ec',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [{ name: 'Catat pengeluaran', short_name: 'Catat', url: '/?add=expense', icons: [{ src: 'pwa-192x192.png', sizes: '192x192' }] }],
      },
    }),
  ],
  build: {
    // Small fonts and pictures stay files too: the security policy (vercel.json) blocks what is written into the CSS.
    assetsInlineLimit: 0,
    rolldownOptions: {
      // jsPDF only loads these to draw HTML or SVG, which the report doesn't do (FR-9.8). They would
      // add 390 kB to what every phone downloads for offline use, so they are not built at all.
      external: ['html2canvas', 'canvg', 'dompurify'],
    },
  },
  define: {
    // Shown in Lainnya; PRD §9 says the version comes from package.json.
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  test: {
    include: ['src/**/*.test.ts', 'api/**/*.test.ts', 'config/**/*.test.ts'],
    // As long as an e2e test may take. The 5 s that Vitest gives say nothing about the code, and a busy computer needs more.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
})
