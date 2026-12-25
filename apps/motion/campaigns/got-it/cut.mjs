import fs from 'node:fs'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { browser } from '../../scripts/browser.mjs'
import { filmLength } from './clock.js'

// Real UI pieces from capture.mjs, moved by one GSAP timeline over a pixel sky.
export const out = 'build/got-it/cut'
const js = [
  ...['plates', 'cast', 'canvas', 'garden', 'studio', 'brand'].map((n) => '../whos-we/' + n),
  'type',
  'clock',
  'cut',
]
  .map((n) => fs.readFileSync(resolve(import.meta.dirname, n + '.js'), 'utf8'))
  .join('\n')
  .replace(/^export /gm, '')
fs.rmSync(out, { recursive: true, force: true })
fs.mkdirSync(out, { recursive: true })
fs.cpSync('build/got-it/ui', out + '/ui', { recursive: true })
fs.copyFileSync('node_modules/gsap/dist/gsap.min.js', out + '/gsap.min.js')
fs.copyFileSync(
  '../www/node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2',
  out + '/dm.woff2',
)
fs.cpSync('campaigns/got-it/fonts', out + '/fonts', { recursive: true })
execFileSync('bun', ['campaigns/got-it/bots.ts'])
fs.writeFileSync(
  out + '/film.js',
  `(async()=>{
await Promise.all(['820 43px DM','700 40px Fredoka','900 40px Unbounded','40px Anton','700 40px JetBrains','italic 40px Instrument'].map((f)=>document.fonts.load(f)))
const bots=${fs.readFileSync('build/got-it/bots.json', 'utf8')}
${js}
if(typeof ready!=='undefined')await ready
window.__timelines.gotit={seek(x){now=x;tl.seek(cutTime(x));paint(cutTime(x))}}
window.__timelines.gotit.seek(0)
})().catch(err=>{console.error(err);throw err})
`,
)
fs.writeFileSync(
  out + '/index.html',
  `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><link rel="icon" href="data:,"><title>Ngertiin — Got it.</title>
<style>
@font-face{font-family:DM;src:url(dm.woff2) format('woff2');font-weight:100 950;font-display:block}
${[
  ['Fredoka', 'fredoka', '300 700'],
  ['Unbounded', 'unbounded', '200 900'],
  ['Anton', 'anton', '400'],
  ['JetBrains', 'jetbrains', '100 800'],
  ['Instrument', 'instrument', '400;font-style:italic'],
]
  .map(([name, file, weight]) => `@font-face{font-family:${name};src:url(fonts/${file}.woff2) format('woff2');font-weight:${weight};font-display:block}`)
  .join('\n')}
html,body{padding:0;margin:0;width:1920px;height:1080px;overflow:hidden;background:#fff}
#stage,#art{position:absolute;left:0;top:0;width:1920px;height:1080px}
#stage{overflow:hidden}#art{z-index:40}#stage div{position:absolute;box-sizing:border-box}img{display:block}
.world{overflow:hidden;isolation:isolate}
.dots{background-image:radial-gradient(#8a72ff 5px,transparent 6px)!important;background-size:60px 60px!important}
.card,.clip{overflow:hidden}.card{background:#fff;box-shadow:0 0 0 1px #17243614,0 34px 80px -24px #17243670}
.sticker{box-shadow:0 0 0 7px #fff,0 16px 26px -6px #123b2780}
.typing{white-space:pre;font:500 15px/24px DM;color:#172436}.typing span{position:absolute;left:3px;top:0}
.typing i{position:absolute;top:3px;width:1.7px;height:18px;background:#ff691f}
.loud{white-space:nowrap;font:800 470px/560px DM;letter-spacing:-.06em;color:#172436}
.mask{overflow:hidden}.mask span{display:inline-block}
.solid{white-space:nowrap;font:900 250px/250px Unbounded;letter-spacing:-.05em}
.band{overflow:hidden}.poster{white-space:nowrap;font:400 226px/216px Anton;text-transform:uppercase;color:#172436}
.hollow{color:transparent;-webkit-text-stroke:5px #172436}
.poster u{display:inline-block;width:56px;height:56px;margin:0 60px 30px;background:#ff691f}
.diff{white-space:nowrap;font:700 158px/196px JetBrains;letter-spacing:-.04em}
.diff em{position:absolute;left:30px;font:500 44px/196px JetBrains;opacity:.5}.diff b{position:absolute;left:112px}.diff span{position:absolute;left:236px}
.diff u{display:inline-block;width:38px;height:38px;margin-left:16px}
.human span{font-family:Instrument;font-style:italic;letter-spacing:-.045em;line-height:1;transform-origin:0 100%;color:#172436}
.pointer{left:0;top:0;width:60px;height:84px;transform-origin:0 0}.pointer svg{display:block;width:60px;height:84px;transform-origin:0 0;filter:drop-shadow(0 5px 5px #17243655)}
.pointer i{position:absolute;left:-55px;top:-55px;width:110px;height:110px;border:7px solid;border-radius:50%;opacity:0;box-sizing:border-box}
.pointer b{position:absolute;left:50px;top:74px;padding:6px 16px 7px;border-radius:11px;color:#fff;font:650 27px/1.2 DM}
.toast svg{position:absolute;left:44px;top:46px;width:78px}.toast b{position:absolute;left:160px;top:0;font:750 62px/154px DM;letter-spacing:-.03em;color:#04241a;white-space:nowrap}
</style>
<script src="gsap.min.js"></script></head><body>
<div id="stage" data-composition-id="gotit" data-width="1920" data-height="1080" data-start="0" data-duration="${filmLength}">
<svg width="0" height="0"><filter id="mosaic" filterUnits="userSpaceOnUse" x="0" y="0" width="1920" height="1080" color-interpolation-filters="sRGB"><feFlood x="4" y="4" width="2" height="2"/><feComposite x="0" y="0" width="10" height="10"/><feTile result="grid"/><feComposite in="SourceGraphic" in2="grid" operator="in"/><feMorphology operator="dilate" radius="5"/></filter></svg>
<canvas id="art" width="1920" height="1080"></canvas></div>
<script>window.__timelines=window.__timelines||{}</script><script src="film.js"></script>
</body></html>`,
)

// Film frames with an open shutter: each one averages eight moments, so fast moves smear instead of stepping.
// `--render` draws every three-second part; `--render 0 3` redraws only those and keeps the rest.
if (process.argv.includes('--render')) {
  const frames = filmLength * 60,
    open = 0.75 / 60,
    parts = Array.from({ length: Math.ceil(frames / 180) }, (_, i) => `build/got-it/parts/${i}.mp4`),
    only = process.argv.slice(process.argv.indexOf('--render') + 1).map(Number)
  fs.mkdirSync('build/got-it/parts', { recursive: true })
  const queue = parts.map((part, i) => [part, i]).filter(([, i]) => !only.length || only.includes(i))
  const draw = async ([part, i]) => {
    const chrome = await browser(),
      page = await chrome.newPage({ viewport: { width: 1920, height: 1080 } }),
      broken = []
    page.on('pageerror', (err) => broken.push(err))
    await page.goto(pathToFileURL(out + '/index.html').href)
    await page.waitForFunction(() => !!window.__timelines?.gotit, null, { timeout: 30000 })
    const film = spawn(
      'ffmpeg',
      [
        ...['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', '480', '-i', '-'],
        '-vf',
        "tmix=frames=8,select='eq(mod(n,8),7)',setpts=N/60/TB,scale=in_range=full:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709,format=yuv420p",
        ...['-r', '60', '-c:v', 'libx264', '-crf', '14', '-preset', 'medium', '-color_range', 'tv'],
        ...['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', part],
      ],
      { stdio: ['pipe', 'inherit', 'inherit'] },
    )
    const done = once(film, 'close')
    for (let f = i * 180; f < Math.min(frames, i * 180 + 180); f++) {
      let shot, blocky
      for (let k = 0; k < 8; k++) {
        // The mosaic takes seconds to draw and hard blocks need no blur, so one moment stands for all eight
        if (!blocky) {
          blocky = await page.evaluate((t) => {
            window.__timelines.gotit.seek(t, false)
            return !!document.querySelector('[style*="#mosaic"]')
          }, f / 60 + (open * k) / 8)
          shot = await page.screenshot({ type: 'jpeg', quality: 95 })
        }
        if (!film.stdin.write(shot)) await once(film.stdin, 'drain')
      }
    }
    film.stdin.end()
    const [status] = await done
    await chrome.close()
    if (status || broken.length) throw broken[0] ?? Error('ffmpeg stopped on ' + part)
  }
  // Five browsers at a time
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (queue.length) await draw(queue.shift())
  }))
  fs.writeFileSync(out + '/parts.txt', parts.map((part) => `file '${resolve(part)}'`).join('\n'))
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', out + '/parts.txt', '-c', 'copy', 'build/got-it/cut.mp4'])
}
