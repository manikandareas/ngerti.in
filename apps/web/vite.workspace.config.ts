import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

import postcss from './postcss.config.js'
import { dataAssets } from './vite.data-assets'
import { mobileGallery } from './vite.mobile-gallery.mjs'

export default defineConfig(({ command }) => ({
  plugins: [
    react(),
    dataAssets(),
    mobileGallery(),
    {
      name: 'workspace-product-only',
      apply: 'build',
      enforce: 'post',
      generateBundle(_options, bundle) {
        for (const output of Object.values(bundle)) {
          if (
            output.type === 'chunk' &&
            output.moduleIds.some((id) =>
              /\/src\/(?:gallery-[^/]+|sidebar-(?:prototype|redesign|footer)|pixel-avatars)\//.test(
                id,
              ),
            )
          )
            this.error(`A development-only prototype entered the product build: ${output.fileName}`)
          if (
            output.type === 'asset' &&
            /^[^/]+\.html$/.test(output.fileName) &&
            output.fileName !== 'index.html'
          )
            this.error(`Unexpected HTML entry in the product build: ${output.fileName}`)
        }
      },
    },
  ],
  // Track the Tailwind config and its shared design tokens across branch changes.
  css: { postcss },
  cacheDir: 'node_modules/.vite-workspace',
  define: {
    __NGERTIIN_WORKSPACE_BUILD__: JSON.stringify({
      mode: command === 'serve' ? 'development' : 'production',
      builtAt: new Date().toISOString(),
    }),
  },
  server: {
    host: '127.0.0.1',
    // Revalidate optimized chunks even when the dependency browser hash is unchanged.
    headers: { 'Cache-Control': 'no-cache' },
    proxy: {
      '/_dev': process.env.NGERTIIN_BACKEND_URL ?? `http://127.0.0.1:${process.env.PORT ?? '8332'}`,
      '/_workspace': {
        target:
          process.env.NGERTIIN_BACKEND_URL ?? `http://127.0.0.1:${process.env.PORT ?? '8332'}`,
        ws: true,
      },
    },
  },
  build: {
    outDir: 'dist-workspace',
    rolldownOptions: {
      input: 'index.html',
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /\/node_modules\/(react|react-dom|scheduler)\// },
            { name: 'schedule', test: /\/node_modules\/(luxon|cron-parser)\// },
            { name: 'cpp-macro', test: /\/@shikijs\/langs\/dist\/cpp-macro\.mjs$/ },
          ],
        },
      },
    },
  },
}))
