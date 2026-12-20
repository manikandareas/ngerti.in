import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { defs, layer, b, orange, white, l, square, star } from './parts.mjs'
import { story, enterShot, pointer } from './scenes.mjs'
import { bridge } from './city.mjs'
import { signature } from '../../components/bao.mjs'

const target = 'build/send'
const times = [0, 1.5, 5.5, 9.5, 13.5, 16, 18.5, 21.5, 24.5, 27, 31.5, 35.5, 38]
const shots = [signature(false), ...story, signature(true)]
// The same square that escapes from Bao's sprout carries the line through the brief and email.
shots[1] += layer('thread', l('M-50 423H1050', orange, 8)) + layer('traveller', square(0, 423, 21))
shots[2] += layer('spark', star(810, 244, 6))
shots[3] += layer('flash', l('M67 388l-20 -5 m25 -13l-15 -15 m13 50l-19 7', orange, 5))
shots[5] += layer('turn', b(-200, -200, 1400, 980, white) + l(bridge, orange, 22))
shots[6] += layer('glint', star(775, 144, 5) + star(799, 129, 2.5))
shots[8] += layer('glint', star(869, 276, 6) + star(902, 297, 4))
shots[9] +=
  layer('mouse', pointer) + layer('click', l('M353 305l-6 -12m-7 24l-10 -1m46 -9l11 -9', orange, 4))
shots[10] += layer('launch', enterShot) + layer('lastPixel', square(465, 264, 22))

const frames = shots
  .map(
    (markup, i) =>
      '<g id="cut' + i + '" visibility="hidden"><g data-k="scene">' + markup + '</g></g>',
  )
  .join('\n')
await mkdir(target, { recursive: true })
await copyFile('node_modules/gsap/dist/gsap.min.js', target + '/gsap.min.js')
await copyFile(
  '../www/node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2',
  target + '/dm.woff2',
)
const read = (p) => readFile(new URL(p, import.meta.url), 'utf8')
const motion =
  'function direct(){\nconst times=' +
  JSON.stringify(times) +
  '\n' +
  (await read('../../components/bao.js')) +
  '\n' +
  (await read('motion.js')) +
  '\n}'
await writeFile(target + '/motion.js', motion)
await writeFile(
  target + '/index.html',
  `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Ngertiin • Before I Hit Send</title>
<style>
@font-face{font-family:DM;src:url(dm.woff2) format("woff2");font-weight:100 1000;font-style:normal;font-display:block}
*{margin:0;padding:0;box-sizing:border-box}
body,#film{background:#fff;overflow:hidden;font-family:DM,Arial,sans-serif}
svg{display:block}
</style>
<script src="gsap.min.js"></script><script src="motion.js"></script></head>
<body><div id="film" style="width:1920px;height:1080px" data-composition-id="send" data-width="1920" data-height="1080" data-start="0" data-duration="38">
<svg width="1920" height="1080" viewBox="0 0 960 540" xmlns="http://www.w3.org/2000/svg">
<defs>${defs}</defs>${frames}
</svg></div>
<script>
window.__timelines = window.__timelines || {}
document.fonts.load("710 120px DM").then(()=>{ window.__timelines.send = direct() })
</script></body></html>`,
)
