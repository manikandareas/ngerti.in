import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const mobile = fileURLToPath(new URL('../mobile/', import.meta.url))
const prefix = '/_mobile-gallery/'
const fixtureModules = new Set([
  'src/api/hooks',
  'src/api/config',
  'src/api/use-server',
  'src/api/servers',
  'src/api/queries',
  'src/api/files',
  ...[
    'chat/live',
    'chat/use-chat',
    'chat/use-archive',
    'chat/full-access',
    'chat/outbox',
    'deck/use-decisions',
    'connect/use-connect',
    'talk/listen',
    'office/use-wake',
    'account/account',
    'account/audit',
    'account/computers',
    'account/members',
    'account/market',
    'account/files',
    'account/memory',
    'account/security',
    'account/usage',
    'account/logins',
    'work/routines',
    'work/board',
    'work/goals',
    'bots/bots',
    'bots/create',
    'search/recent',
    'review/use-review',
    'review/use-patches',
    'review/ship',
    'remote/use-remote',
    'terminal/connect',
  ].map((name) => 'src/features/' + name),
])

// Keep Expo's React, styling and native adapters inside the development preview.
async function preview() {
  const { styles } = await import(new URL('../mobile/gallery/styles.mjs', import.meta.url).href)
  const result = await build({
    configFile: false,
    root: mobile,
    logLevel: 'error',
    oxc: { jsx: { development: false, runtime: 'automatic' } },
    define: { global: 'globalThis', __DEV__: 'true', 'process.env.NODE_ENV': '"production"' },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: [
        { find: /^react-native-svg$/, replacement: resolve(mobile, 'gallery/svg.jsx') },
        { find: /^react-native$/, replacement: resolve(mobile, 'gallery/rn.jsx') },
        {
          find: 'lucide-react-native',
          replacement: resolve(
            mobile,
            '../web/node_modules/lucide-react/dist/esm/lucide-react.mjs',
          ),
        },
        {
          find: /^(expo[-\/].*|react-native-(?!web$).*|uniwind|@shopify\/.*)$/,
          replacement: resolve(mobile, 'gallery/device.jsx'),
        },
      ],
    },
    plugins: [
      {
        name: 'mobile-fixtures',
        enforce: 'pre',
        resolveId(source, importer) {
          if (!importer?.startsWith(mobile) || !source.startsWith('.')) return
          const name = resolve(importer, '..', source).slice(mobile.length).replaceAll('\\', '/')
          if (name === 'src/kit/face-frames') return resolve(mobile, 'gallery/pixels.js')
          if (name.endsWith('.dom')) return resolve(mobile, 'gallery/monitor.jsx')
          if (name.startsWith('src/system/')) return resolve(mobile, 'gallery/device.jsx')
          if (fixtureModules.has(name)) return resolve(mobile, 'gallery/fixtures.jsx')
        },
      },
    ],
    build: {
      write: false,
      lib: { entry: 'gallery/main.jsx', formats: ['es'] },
      rolldownOptions: { output: { codeSplitting: false } },
    },
  })
  const { output } = Array.isArray(result) ? result[0] : result
  if (output.length !== 1 || output[0].type !== 'chunk')
    throw new Error('The mobile preview must be self-contained.')
  const [chunk] = output
  return {
    'frame.js':
      `window.addEventListener('error', event => {
  const error = event.message + ' at ' + event.lineno
  document.getElementById('root').innerText = error
  parent.postMessage({ gallery:true, ready:new URLSearchParams(location.search).get('screen'), error },location.origin)
}, {once:true})\n` + chunk.code,
    'frame.css': await styles(),
    'redesign.css':
      readFileSync(resolve(mobile, '../web/src/styles/transitions-root.css'), 'utf8') +
      readFileSync(resolve(mobile, 'gallery/redesign/design.css'), 'utf8'),
  }
}

export function mobileGallery() {
  return {
    name: 'mobile-gallery',
    apply: 'serve',
    configureServer(server) {
      let bundle
      server.watcher.add(
        ['src', 'app', 'global.css', 'gallery'].map((path) => resolve(mobile, path)),
      )
      server.watcher.on('all', (_, file) => {
        if (file.startsWith(mobile)) bundle = undefined
      })
      server.middlewares.use(prefix, async (req, res, next) => {
        const name = req.url.split('?')[0].slice(1)
        res.setHeader('Cache-Control', 'no-cache')
        if (name === 'frame.html') {
          res.setHeader('Content-Type', 'text/html; charset=utf-8')
          res.setHeader(
            'Content-Security-Policy',
            "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src data: blob:; form-action 'none'; base-uri 'none'",
          )
          const extra =
            new URLSearchParams(req.url.split('?')[1]).get('design') === 'next'
              ? '<link rel="stylesheet" href="redesign.css">'
              : ''
          return res.end(
            `<!doctype html><html lang="id"><meta charset="utf-8"><link rel="stylesheet" href="frame.css">${extra}<body><div id="root"></div><script type="module" src="frame.js"></script></body></html>`,
          )
        }
        if (!['frame.js', 'frame.css', 'redesign.css'].includes(name)) return next()
        try {
          const files = await (bundle ??= preview())
          res.setHeader('Content-Type', name.endsWith('.js') ? 'text/javascript' : 'text/css')
          res.end(files[name])
        } catch (error) {
          bundle = undefined
          next(error)
        }
      })
    },
  }
}
