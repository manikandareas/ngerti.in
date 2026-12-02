import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '../apps/web/node_modules/@vitejs/plugin-react/dist/index.js'

const root = fileURLToPath(new URL('.', import.meta.url))
const web = fileURLToPath(new URL('../apps/web/', import.meta.url))
export default defineConfig({
  root,
  plugins: [react()],
  define: {
    __NGERTIIN_WORKSPACE_BUILD__: JSON.stringify({ mode: 'production', builtAt: 'benchmark' }),
  },
  resolve: {
    alias: {
      react: web + 'node_modules/react',
      'react-dom': web + 'node_modules/react-dom',
      '@tanstack/react-query': web + 'node_modules/@tanstack/react-query',
    },
  },
  css: { postcss: web },
  server: {
    host: '127.0.0.1',
    port: 8775,
    strictPort: true,
    fs: { allow: [fileURLToPath(new URL('..', import.meta.url))] },
  },
  build: { outDir: '.dist', emptyOutDir: true },
})
