import { resolve } from 'node:path'
import postcss from '../../web/postcss.config.js'

// Run from apps/web so the workspace's Tailwind sources and React runtime
// resolve exactly as in the product. Astro serves only the compiled frame.
export default {
  root: import.meta.dirname,
  base: './',
  publicDir: false,
  envDir: false,
  css: { postcss },
  plugins: [
    {
      name: 'demo-browser-stream',
      enforce: 'pre',
      resolveId(source, importer) {
        if (
          importer?.endsWith('/browser/useLiveBrowser.ts') &&
          source.endsWith('/workspace-stream-socket')
        )
          return resolve(import.meta.dirname, 'browser.ts')
      },
    },
    // The tour uses the English fallback, so omit translation catalogs.
    {
      name: 'demo-english',
      load(id) {
        if (id.includes('/src/i18n/locales/') && id.endsWith('.json')) return '{}'
      },
    },
  ],
  resolve: {
    alias: Object.fromEntries(
      ['react', 'react-dom', '@tanstack/react-query'].map((name) => [
        name,
        resolve('node_modules', name),
      ]),
    ),
  },
  build: {
    outDir: '../public/workspace',
    emptyOutDir: true,
  },
}
