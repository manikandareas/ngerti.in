// Build the isolated review surface without the development server, backend proxies or product entry.
import { copyFile, rename } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import react from '@vitejs/plugin-react'
import { build } from 'vite'

import postcss from '../postcss.config.js'

const root = fileURLToPath(new URL('../', import.meta.url))
const outDir = resolve(root, '../../.dev/workspace-gallery')
process.chdir(root)
await build({
  root,
  configFile: false,
  envDir: false,
  publicDir: false,
  css: { postcss },
  plugins: [react()],
  define: {
    __NGERTIIN_WORKSPACE_BUILD__: JSON.stringify({
      mode: 'development',
      builtAt: new Date().toISOString(),
    }),
  },
  build: {
    outDir,
    emptyOutDir: true,
    rolldownOptions: { input: resolve(root, 'gallery-workspace.html') },
  },
})
for (const file of ['favicon.svg', 'google-drive.svg', 'github-light.svg', 'notion-light.svg']) {
  await copyFile(resolve(root, 'public', file), resolve(outDir, file))
}
await rename(resolve(outDir, 'gallery-workspace.html'), resolve(outDir, 'index.html'))
