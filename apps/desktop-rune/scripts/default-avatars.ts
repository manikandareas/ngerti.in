// Compile the two local DiceBear styles used by web/src/lib/defaultAvatar.ts.
// Only baked artwork and numeric choices enter the native app.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

import { defaultAvatar } from '../../web/src/lib/defaultAvatar.ts'

const web = createRequire(new URL('../../web/package.json', import.meta.url))
const { Avatar, Style } = web('@dicebear/core/lite')
const notionists = JSON.parse(readFileSync(web.resolve('@dicebear/styles/notionists.json'), 'utf8'))
const glass = JSON.parse(readFileSync(web.resolve('@dicebear/styles/glass.json'), 'utf8'))
const sharp = web('sharp')

const side = 112
const mask = 250
const render = async (svg: string, size = side): Promise<Buffer> =>
  sharp(Buffer.from(svg)).resize(size, size).ensureAlpha().raw().toBuffer()

export async function defaultAvatars(out: string) {
  const style = new Style(notionists)
  const empty = Object.fromEntries(
    Object.keys(notionists.components).map((name) => [name + 'Probability', 0]),
  )
  const graphics = ['', ...Object.keys(notionists.components.clothesGraphic.variants).sort()]
  const layers: string[] = []
  const data: number[] = []
  for (const { name } of notionists.canvas.elements) {
    const { variants, probability = 100 } = notionists.components[name]
    const frames: number[][] = []
    const overlays = name === 'clothes' ? graphics : ['']
    for (const variant of Object.keys(variants).sort()) {
      assert(!variants[variant].weight && !variants[variant].hides)
      for (const graphic of overlays) {
        const avatar = new Avatar(style, {
          ...empty,
          [name + 'Probability']: 100,
          [name + 'Variant']: [variant],
          ...(graphic && { clothesGraphicProbability: 100, clothesGraphicVariant: [graphic] }),
        })
        const rgba = await render(avatar.toString())
        // Store just the occupied rows and columns of each monochrome layer.
        let x0 = side,
          y0 = side,
          x1 = 0,
          y1 = 0
        for (let i = 0; i < side * side; i++) {
          if (!rgba[i * 4 + 3]) continue
          const x = i % side,
            y = Math.floor(i / side)
          x0 = Math.min(x0, x)
          y0 = Math.min(y0, y)
          x1 = Math.max(x1, x + 1)
          y1 = Math.max(y1, y + 1)
        }
        assert(x0 < x1 && y0 < y1, 'Missing layer ' + name + '/' + variant)
        frames.push([data.length, x0, y0, x1, y1])
        for (let y = y0; y < y1; y++)
          for (let x = x0; x < x1; x++) {
            const i = (y * side + x) * 4
            data.push(rgba[i], rgba[i + 3])
          }
      }
    }
    layers.push(
      `Layer {chance: ${probability}., show: "${name}Probability", pick: "${name}Variant", overlays: ${overlays.length}, frames: &${JSON.stringify(frames)}}`,
    )
  }
  writeFileSync(join(out, 'notionists.bin'), Uint8Array.from(data))

  // Both Glass layers are white with the same Gaussian blur. Rasterize once
  // with padding for the blur, then rotate/translate these masks per team.
  const { shape } = glass.components
  const shapes = Object.keys(shape.variants).sort()
  const [a, b, defs] = glass.canvas.elements
  for (const layer of [a, b]) {
    assert.equal(layer.attributes.opacity, '.6')
    assert.equal(layer.children[0].attributes.transform, 'translate(-25 -24.4)')
  }
  assert.deepEqual(
    [shape.width, shape.height, shape.rotate.min, shape.rotate.max],
    [150, 149.4, -160, 160],
  )
  for (const axis of ['x', 'y']) assert.deepEqual(shape.translate[axis], { min: -50, max: 50 })
  for (const filter of defs.children)
    assert.equal(filter.children.at(-1).attributes.stdDeviation, '16')
  const masks = []
  for (const key of shapes) {
    const [path] = shape.variants[key].elements
    assert.equal(path.attributes.fill, '#ffffff')
    const image = await render(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-50 -50 250 250"><defs><filter id="blur" filterUnits="userSpaceOnUse" x="-50" y="-50" width="250" height="250"><feGaussianBlur stdDeviation="16"/></filter></defs><path filter="url(#blur)" d="${path.attributes.d}" fill="white"/></svg>`,
      mask,
    )
    masks.push(image.filter((_, i) => i % 4 === 3))
  }
  writeFileSync(join(out, 'glass.bin'), Buffer.concat(masks))
  const colors = (list: string[]) =>
    list
      .sort()
      .map((value) => '0x' + value.replace('#', ''))
      .join(',')
  const webSource = readFileSync(
    new URL('../../web/src/lib/defaultAvatar.ts', import.meta.url),
    'utf8',
  )
  const paper = webSource.match(/backgroundColor:\s*\[([^\]]+)\]/)?.[1].match(/[a-f0-9]{6}/g)
  assert(paper && paper.length > 1)
  writeFileSync(
    join(out, 'default-avatars.rs'),
    `
const SIDE: usize = ${side};
const MASK: usize = ${mask};
const SHAPES: usize = ${shapes.length};
const GRAPHIC_CHANCE: f64 = ${notionists.components.clothesGraphic.probability}.;
const USER_COLORS: &[u32] = &[${colors(paper)}];
const TEAM_COLORS: &[u32] = &[${colors(glass.colors.background.values.slice())}];
const LAYERS: &[Layer] = &[${layers.join(',\n')}];
`,
  )

  // Compare the native composition to independent, complete web SVGs.
  const seeds = [
    'lunar-winter',
    '晴れ🌱',
    '874f450160089c1fb5018de2',
    '0efbcdb5-dd12-4e40-a944-a3108e73',
    'Mamá',
  ]
  const refs = []
  for (const seed of seeds)
    for (const kind of ['user', 'team'] as const) {
      const uri = defaultAvatar(kind, seed)
      const svg = decodeURIComponent(uri.slice(uri.indexOf(',') + 1))
      // Give librsvg room for the filter's offscreen source before cropping
      // the result to the viewport, as in a browser's SVG rendering pipeline.
      if (kind === 'team') {
        const padded = svg.replace('viewBox="0 0 100 100"', 'viewBox="-50 -50 200 200"')
        refs.push(
          await sharp(Buffer.from(padded))
            .resize(side * 2, side * 2)
            .extract({ left: side / 2, top: side / 2, width: side, height: side })
            .ensureAlpha()
            .raw()
            .toBuffer(),
        )
      } else {
        refs.push(await render(svg))
      }
    }
  writeFileSync(join(out, 'default-refs.rgba'), Buffer.concat(refs))
  writeFileSync(join(out, 'default-seeds.rs'), `&${JSON.stringify(seeds)}`)
}
