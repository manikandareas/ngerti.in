import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { width, height, seconds, dir, format } from './formats.mjs'
import { opening, composer } from '../campaigns/morning-routine/opening.mjs'

import { team, daylight, results, decision } from '../campaigns/morning-routine/story.mjs'
import { end } from '../campaigns/morning-routine/end.mjs'
const proof = format === 'proof'
const teaser = format === 'teaser'
const asset = (name) => 'build/source/' + name
const read = (name) => readFile('campaigns/morning-routine/' + name, 'utf8')
const art = JSON.parse(await readFile(asset('art.json'), 'utf8'))
await mkdir(dir, { recursive: true })
for (const name of ['mark.png', 'dm.woff2', 'morning.png'])
  await copyFile(asset(name), dir + '/' + name)
await copyFile('node_modules/gsap/dist/gsap.min.js', dir + '/gsap.min.js')
await writeFile(
  dir + '/motion.js',
  `function buildTimeline() {
${await read('opening.js')}
${teaser ? await read('teaser.js') : await read('composer.js')}
${proof || teaser ? '' : await read('story.js')}
${proof ? '' : await read('end.js')}
return tl
}`,
)
const html = `<!doctype html><html lang="en">
<head><meta charset="utf-8"><title>Ngertiin • Morning routine</title>
<style>${await read('opening.css')}${await read('story.css')}</style>
<script src="gsap.min.js"></script><script src="motion.js"></script></head>
<body>
<div id="film" class="${width < height ? 'tall' : ''} ${format}" style="width:${width}px;height:${height}px" data-composition-id="morning" data-start="0" data-duration="${seconds}" data-width="${width}" data-height="${height}">
<svg width="0" height="0" style="position:absolute"><defs>${art.team}</defs></svg>
${opening(art)}${teaser ? decision + end : composer + (proof ? '' : team + daylight + results + end)}
</div>
<script>
document.fonts.load('480 68px DM').then(() => {
window.__timelines = window.__timelines || {}
window.__timelines.morning = buildTimeline()
})
</script>
</body></html>`
await writeFile(dir + '/index.html', html)
console.log(format, width, height, seconds + 's')
