import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig(({ command }) => ({
  plugins: [react()],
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
      '/_workspace': {
        target:
          process.env.NGERTIIN_BACKEND_URL ?? `http://127.0.0.1:${process.env.PORT ?? '8332'}`,
        ws: true,
      },
    },
  },
  build: {
    outDir: 'dist-workspace',
    rollupOptions: { input: { main: 'index.html', pixelAvatars: 'pixel-avatars.html',
        sidebarPrototype: 'sidebar-prototype.html',
        sidebarRedesign: 'sidebar-redesign.html',
        galleryChat: 'gallery-chat.html',
        gallerySecondarySidebar: 'gallery-secondary-sidebar.html',
        galleryComposer: 'gallery-composer.html',
      },
    },
  },
}))
