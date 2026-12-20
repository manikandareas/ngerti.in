import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { chromePath } from '../../scripts/browser.mjs'
import './dialogue.mjs'

const path = 'build/we-final',
  where = path + '/film',
  snapshot = path + '/snapshot'
const read = (n) => fs.readFileSync(n, 'utf8')
const local = (n) => read(resolve(import.meta.dirname, n))
const data = (x) => JSON.stringify(x).replaceAll('<', '\\u003c')
fs.mkdirSync(where, { recursive: true })

// Preserve the approved Paper components and their demo data across app changes.
// To refresh, build the www demo against the current web components, offline.
if (!fs.existsSync(snapshot + '/dom.json') || process.argv.includes('--refresh')) {
  execFileSync(
    'node_modules/.bin/vite',
    ['build', '--config', resolve(import.meta.dirname, 'vite.config.mjs')],
    { cwd: resolve('../web'), stdio: 'inherit' },
  )
  execFileSync(process.execPath, ['extract.mjs'], { cwd: import.meta.dirname, stdio: 'inherit' })
}
const assets = snapshot + '/app/assets/'
const css = [
  ...fs
    .readdirSync(assets)
    .filter((n) => n.endsWith('.css') && !n.startsWith('ProjectTerminal'))
    .map((n) => read(assets + n)),
  local('north.css'),
  local('layers.css'),
]
  .join('\n')
  .replaceAll(':root', 'html')
  .replace(/(-?[0-9]*\.?[0-9]+)rem\b/g, (_, n) => Number(n) * 16 + 'px')
const tree = JSON.parse(read(snapshot + '/dom.json'))
const js = ['plates', 'cast', 'canvas', 'garden', 'studio', 'brand', 'product', 'story', 'phone']
  .map((n) => local(n + '.js'))
  .join('\n')
fs.copyFileSync('node_modules/gsap/dist/gsap.min.js', where + '/gsap.min.js')
fs.copyFileSync(
  '../www/node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2',
  where + '/dm.woff2',
)
fs.writeFileSync(
  where + '/film.js',
  `(async()=>{
const {lines,poses}=${read(path + '/performance.json')}
const sheetCSS=${data(css)},uiTree=${data(tree)}
${js}
await Promise.all([ready,document.fonts.load('660 52px DM'),document.fonts.load('820 215px DM'),...[...body.querySelectorAll('img')].map(img=>img.decode())])
resizeScenes()
await document.fonts.ready
paint(0)
// Drive canvas, captions and the shadow DOM from a single seekable clock.
// A property setter also runs when seeking with callbacks suppressed.
const playhead={get seconds(){return T},set seconds(s){paint(Math.round(s*60)/60)}}
window.__timelines.whoswe=gsap.timeline({paused:true}).to(playhead,{seconds:40,duration:40,ease:'none'})
})().catch(err=>{console.error(err);throw err})
`,
)
fs.writeFileSync(
  where + '/index.html',
  `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><link rel="icon" href="data:,"><title>Ngertiin — Who’s We?</title>
<style>
@font-face{font-family:DM;src:url(dm.woff2) format('woff2');font-weight:100 950;font-display:block}
html,body{padding:0;margin:0;width:1920px;height:1080px;overflow:hidden;background:white;font-family:DM,Arial,sans-serif}
.film{position:relative;width:1920px;height:1080px;overflow:hidden;isolation:isolate}
.film canvas{position:absolute;inset:0;display:block;width:100%;height:100%}
.film .product{position:absolute;inset:0;pointer-events:none;transform-origin:0 0;height:216px;width:384px}
</style>
<script src="gsap.min.js"></script></head><body>
<div id="film" class="film" data-composition-id="whoswe" data-width="1920" data-height="1080" data-start="0" data-duration="40"><canvas width="1920" height="1080"></canvas><div inert class="product"></div><canvas width="1920" height="1080" class="front"></canvas></div>
<script>window.__timelines=window.__timelines||{}</script><script src="film.js"></script>
</body></html>`,
)

if (process.argv.includes('--render')) {
  execFileSync(
    'node_modules/.bin/hyperframes',
    [
      'render',
      where,
      '--fps',
      '60',
      '--quality',
      'high',
      '--workers',
      process.env.WORKERS || '3',
      '--output',
      path + '/picture.mp4',
    ],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        ELEVENLABS_API_KEY: undefined,
        HYPERFRAMES_BROWSER_PATH: chromePath,
        HYPERFRAMES_NO_TELEMETRY: '1',
        HF_CLI_TELEMETRY_DISABLED: '1',
      },
    },
  )
}
