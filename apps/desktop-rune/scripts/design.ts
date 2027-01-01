// Cargo build input. All rendering below happens at build time, without a JS runtime in Rune.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

import { themes } from '../../../packages/design-tokens/src/tokens.mjs'
import {
  GRID,
  pixelAccessories,
  pixelAnimations,
  pixelFaces,
  pixelShapes,
  randomPixelAvatar,
  renderPixels,
  samplePose,
  type PixelAvatar,
} from '../../../packages/pixel-avatar/engine.ts'
import { avatarColors } from '../../../packages/pixel-avatar/palette.ts'
import { skills, templates, skillMarkdown } from '../../web/src/views/cloud/catalogContent.ts'
import appIcons from '../../web/src/views/settings/appIcons.json'
import { Panorama } from '../../web/src/views/onboarding/Artwork.tsx'
import { AgentProviderIcon } from '../../web/src/components/agent/panel/icons.tsx'
import { PX_CROWN } from '../../web/src/components/ui/chatGlyphs.ts'
import { AGENT_PROVIDERS } from '../../web/src/types/runtime.ts'
import { AVATAR_GRADIENTS } from '../../web/src/lib/avatarPalette.ts'
import { defaultAvatars } from './default-avatars.ts'

const web = createRequire(new URL('../../web/package.json', import.meta.url))
const { createElement } = web('react')
const { renderToStaticMarkup } = web('react-dom/server')
const { icons } = web('lucide-react')
const sharp = web('sharp')
const out = process.env.OUT_DIR
assert(out, 'Run this generator through Cargo')
writeFileSync(
  join(out, 'marketplace.json'),
  JSON.stringify({ templates, skills: skills.map((s) => ({ ...s, markdown: skillMarkdown(s) })) }),
)
await defaultAvatars(out)
const source: string[] = []
const hex = (value: string) => {
  assert.match(value, /^#[a-fA-F0-9]{6}$/)
  return `0x${value.slice(1)}`
}
const color = (value: string | { color: string; alpha: number }) => {
  if (typeof value === 'string') return `Color::srgb(${hex(value)})`
  assert(value.alpha >= 0 && value.alpha <= 1)
  return `Color::srgb(${hex(value.color)}).alpha(${value.alpha}f32)`
}

const names: Record<string, string> = {
  'surface.canvas': 'canvas',
  'surface.sheet': 'sheet',
  'surface.raised': 'raised',
  'surface.sunken': 'sunken',
  'text.primary': 'ink',
  'text.secondary': 'secondary',
  'text.tertiary': 'muted',
  'text.inverse': 'inverse',
  'bubble.user': 'bubble',
  'bubble.assistant': 'assistant',
  'state.selected': 'selected',
  'state.hover': 'hover',
  'line.control': 'line',
  'line.focus': 'focus',
  'line.active': 'active',
  'accent.primary': 'accent',
  'action.primary': 'action',
  'status.danger': 'danger',
}
const keys = Object.keys(themes.light)
assert.deepEqual(keys.sort(), Object.keys(themes.dark).sort())
const field = (token: string) => names[token] ?? token.replaceAll('.', '_')
source.push(`#[allow(dead_code)] // The shared palette includes states beyond this screen.
#[derive(Clone, Copy)]
pub(crate) struct Palette {
    pub dark: bool,
    ${keys.map((key) => `pub ${field(key)}: Color,`).join('\n')}
}
impl Palette {
    pub fn new(dark: bool) -> Self {
        ${Object.entries(themes)
          .map(
            ([name, theme]) => `
        static ${name.toUpperCase()}: std::sync::LazyLock<Palette> = std::sync::LazyLock::new(|| Palette {
            dark: ${name === 'dark'},
            ${keys.map((key) => `${field(key)}: ${color(theme[key])},`).join('\n')}
        });`,
          )
          .join('\n')}
        if dark { *DARK } else { *LIGHT }
    }
    fn tint(&self, name: &str) -> Color {
        match name {
            ${keys
              .filter((key) => key.startsWith('avatar.'))
              .map((key) => `"${key.slice(7)}" => self.${field(key)},`)
              .join('\n')}
            _ => Color::TRANSPARENT,
        }
    }
}
const GRADIENTS: &[(u32,u32)] = &[${AVATAR_GRADIENTS.map(({ from, to }) => `(${hex(from)}, ${hex(to)})`).join(',')}];`)

const vars = (css: string) =>
  Object.fromEntries([...css.matchAll(/--([a-z-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]))
const css = (file: string) => readFileSync(`../web/src/styles/${file}.css`, 'utf8')
const root = vars(css('transitions-root'))
const curve = root['ease-smooth-out']
  .match(/^cubic-bezier\(([^)]+)\)$/)?.[1]
  .split(',')
  .map(Number)
assert(curve?.length === 4 && curve.every(Number.isFinite))
source.push(`const SMOOTH: Easing = Easing::cubic(${curve.map((n) => `${n}f32`).join(',')});`)
function value(name: string, tokens = root): number {
  const raw = tokens[name]
  assert(raw, `Unknown CSS variable --${name}`)
  if (raw.startsWith('var(--')) return value(raw.slice(6, -1), tokens)
  assert.match(raw, /^\d+(\.\d+)?(ms|px)?$/)
  return parseFloat(raw) / (raw.endsWith('ms') ? 1000 : 1)
}
for (const name of [
  'duration-quick',
  'dropdown-open-dur',
  'dropdown-close-dur',
  'dropdown-pre-scale',
  'dropdown-closing-scale',
  'modal-open-dur',
  'modal-close-dur',
  'modal-scale',
  'modal-scale-close',
  'screen-enter-dur',
  'page-slide-distance',
]) {
  source.push(`const ${name.replaceAll('-', '_').toUpperCase()}: f32 = ${value(name)}f32;`)
}
const navigation = css('navigation')
const transitions = css('transitions')
for (const [name, selector] of [
  ['PANEL', ''],
  ['DETAIL', '.t-detail-sidebar-content'],
  ['LOADED', '.t-detail-loaded-content'],
  ['COMPOSER', '.t-agent-composer-reveal'],
  ['SEND', '.t-message-send'],
]) {
  const block = selector && (navigation + transitions).split(`${selector} {`)[1]?.split('}')[0]
  assert(!selector || block)
  const tokens = { ...root, ...vars(block ?? '') }
  const props = ['panel-translate-y', 'panel-open-dur', 'panel-close-dur'].map(
    (key) => `${value(key, tokens)}f32`,
  )
  source.push(`pub(crate) const ${name}: Reveal = Reveal(${props.join(',')});`)
}

// Keep the exact Lucide paths, viewport and round stroke caps. See licenses/lucide-react.txt.
const iconNames = `search settings panel-left panel-right arrow-left arrow-right x plus chevron-down
  send refresh-cw message-circle code inbox columns-3 store log-out ellipsis chevron-right panel-bottom
  layout-grid paperclip bot arrow-up file-text folder user check messages-square maximize-2 minus
  chevron-left info keyboard monitor clock menu command hash brain archive chart-no-axes-combined key-round
  users sliders-horizontal user-lock circle-user-round globe external-link rotate-cw folder-open sun moon
  mic square at-sign message-square-plus user-plus users-round copy arrow-down download file-image
  play pause trash-2 chart-column chart-line chart-pie expand image`.split(/\s+/)
source.push(`fn glyph(name: &str) -> &'static Icon { match name {`)
for (const name of iconNames) {
  const key = name
    .split('-')
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join('')
  assert(icons[key], `Missing Lucide icon ${name}`)
  const body = renderToStaticMarkup(createElement(icons[key], { strokeWidth: 1.75 }))
  assert(body.includes('viewBox="0 0 24 24"'))
  source.push(`"${name}" => { static I: Icon = Icon::svg("${name}", r##"${body}"##); &I },`)
}
source.push(`_ => glyph("info") } }`)

// OpenAI and Meta marks use Font Awesome Free. See licenses/fontawesome-brands.txt.
source.push(`fn provider_mark(name: &str) -> Option<&'static Icon> { match name {`)
for (const provider of AGENT_PROVIDERS) {
  const svg = renderToStaticMarkup(createElement(AgentProviderIcon, { provider }))
  source.push(
    `"${provider}" => { static MARK: Icon = Icon::svg("provider-${provider}", r##"${svg}"##); Some(&MARK) },`,
  )
}
source.push(`_ => None } }`)

// Bake the -20° tilt from channelParts.tsx. A transformed child forces full sidebar repaints.
assert(PX_CROWN.length === 4 && PX_CROWN.every((row) => row.length === 7))
const crown = Buffer.alloc(128 * 128 * 4)
const angle = (20 * Math.PI) / 180
const cos = Math.cos(angle)
const sin = Math.sin(angle)
for (let i = 0; i < 128 * 128; i++) {
  // Sample the original 7 × 4 grid about its centre in an 8 × 8 square, 16 samples per dot.
  const x = ((i % 128) + 0.5) / 16 - 4
  const y = (Math.floor(i / 128) + 0.5) / 16 - 4
  const row = Math.floor(2 + x * sin + y * cos)
  const col = Math.floor(3.5 + x * cos - y * sin)
  if (PX_CROWN[row]?.[col] === '#') crown.writeUInt32BE(0xf7c948ff, i * 4)
}
writeFileSync(join(out, 'crown.rgba'), crown)

// Keep the finite hover bounce independent from the idle animation clock.
const sprite = readFileSync('../web/src/components/agent/BotAvatarImage.tsx', 'utf8')
const bounce = Number(sprite.match(/\(now - boop\) \/ (\d+)/)?.[1])
const lift = -samplePose('still', 0, 0, 0.5).dy
assert(bounce > 0 && lift > 0)
source.push(`const BOUNCE_HALF_MS: u64 = ${bounce / 2};
const BOUNCE_LIFT: f32 = ${lift / GRID}f32;`)

const officeStyles = readFileSync(
  '../web/src/components/secondary-sidebar/secondary-sidebar.css',
  'utf8',
)
for (const [theme, selector, hide] of [
  ['paper', 'html.light :is(.pixel-office, .office-wall)', 'night'],
  ['ink', '.office-wall', 'day'],
]) {
  const palette = vars(officeStyles.split(`${selector} {`)[1].split('}')[0])
  for (const scene of ['start', 'code', 'mfa']) {
    const artwork = renderToStaticMarkup(createElement(Panorama, { scene }))
    const svg = artwork
      .slice(artwork.indexOf('<svg'), artwork.lastIndexOf('</svg>') + 6)
      .replaceAll(`class="office-${hide}"`, 'display="none"')
      .replace(/var\(--(office-[a-z]+)\)/g, (_: string, name: string) => {
        assert(palette[name], name)
        return palette[name]
      })
    const bytes = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer()
    assert.equal(bytes.length, 208 * 60 * 4)
    // The panorama uses two 4-point steps at each corner of its 384-point frame.
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < (y < 2 ? 4 : 2); x++)
        for (const i of [y, 59 - y]) for (const j of [x, 207 - x]) bytes[(i * 208 + j) * 4 + 3] = 0
    writeFileSync(join(out, `office-${theme}-${scene}.rgba`), bytes)
  }
}

// Tiny predecoded thumbnails keep all icon choices visible on the first Settings frame.
const choices = []
const thumbnails = []
for (const { id, name } of appIcons) {
  assert.match(id, /^[A-Z][0-9]*$/)
  const relative = `/../web/public/app-icons/${id}.png`
  const data = await sharp(join(import.meta.dir, '..', relative))
    .resize(144, 144)
    .ensureAlpha()
    .raw()
    .toBuffer()
  assert.equal(data.length, 144 * 144 * 4)
  thumbnails.push(data)
  choices.push(
    `Choice { id: "${id}", name: ${JSON.stringify(name)}, png: include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "${relative}")) }`,
  )
}
writeFileSync(join(out, 'app-icons.rs'), `&[${choices.join(',')}]`)
writeFileSync(join(out, 'app-icons.rgba'), Buffer.concat(thumbnails))

// Store each raster row and each block of eight row IDs once across every costume and pose.
const keysOf = <T extends object>(source: T) => Object.keys(source) as (keyof T & string)[]
const shapes = keysOf(pixelShapes)
const faces = keysOf(pixelFaces)
const accessories = keysOf(pixelAccessories)
const colors = keysOf(avatarColors)
const animations = keysOf(pixelAnimations)
for (const [name, keys] of Object.entries({ shapes, faces, accessories, colors, animations })) {
  source.push(`const ${name.toUpperCase()}: &[&str] = &${JSON.stringify(keys)};`)
}
const pose = samplePose('still', 0)
const blocks: number[] = []
const blockIds = new Map<string, number>()
const banks = []
const tracks = []
const rowIds = new Map<string, number>()
const rows: number[] = []
const atlas: number[] = []
const lookup = new Map<string | null, number>()
const palettes = colors.map(() => [] as number[])
function bake(avatar: PixelAvatar, pose: ReturnType<typeof samplePose>) {
  const frame = renderPixels(avatar, pose)
  for (let pixel = 0; pixel < frame.length; pixel++) {
    const paint = frame[pixel]
    if (lookup.has(paint)) continue
    lookup.set(paint, lookup.size)
    colors.forEach((color, i) => {
      const rgba = renderPixels({ ...avatar, color }, pose)[pixel]
      palettes[i].push(rgba ? parseInt(rgba.slice(1) + 'ff', 16) : 0)
    })
  }
  const row = new Uint8Array(GRID)
  const block = new Uint16Array(8)
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) row[x] = lookup.get(frame[y * GRID + x])!
    const id = String.fromCharCode(...row)
    if (!rowIds.has(id)) {
      rowIds.set(id, rowIds.size)
      rows.push(...row)
    }
    block[y % 8] = rowIds.get(id)!
    if (y % 8 === 7) {
      const key = String.fromCharCode(...block)
      if (!blockIds.has(key)) {
        blockIds.set(key, blockIds.size)
        for (const index of block) blocks.push(index & 255, index >> 8)
      }
      const index = blockIds.get(key)!
      atlas.push(index & 255, index >> 8)
    }
  }
}
const base = randomPixelAvatar('rune')
// The clock samples at most every 75 ms. Merge poses whose integer body
// dimensions are identical before rendering the accessory and face combinations.
const frameMs = Number(sprite.match(/now - frameAt < (\d+)/)?.[1])
assert(frameMs > 0 && 3600 % frameMs === 0)
const slots = 3600 / frameMs
for (const shape of shapes) {
  const { w, h } = pixelShapes[shape]
  const ids = new Map<string, number>()
  const poses: (typeof pose)[] = []
  const add = (sample: typeof pose) => {
    const key = JSON.stringify({
      ...sample,
      sx: Math.round(sample.sx * w),
      sy: Math.round(sample.sy * h),
      zz:
        sample.zz < 0
          ? -1
          : [Math.round(sample.zz * 6), Math.round(sample.zz * 2), sample.zz > 0.5],
    })
    if (!ids.has(key)) {
      ids.set(key, poses.length)
      poses.push(sample)
    }
    return ids.get(key)!
  }
  add(pose)
  tracks.push(
    animations.map((animation) =>
      Array.from({ length: slots }, (_, n) => add(samplePose(animation, (n + 0.5) * frameMs))),
    ),
  )
  assert(poses.length <= 256)
  banks.push([atlas.length / 8, poses.length])
  for (const face of faces)
    for (const accessory of accessories)
      for (const blush of [false, true])
        for (const outline of [false, true]) {
          const recipe = { ...base, shape, face, accessory, blush, outline, color: 'mint' } as const
          for (const frame of poses) bake(recipe, frame)
        }
}
source.push(`const FRAME_MS: u32 = ${frameMs};
const BANKS: &[[usize; 2]] = &${JSON.stringify(banks)};
const TRACKS: &[[[u8; ${slots}]; ${animations.length}]] = &${JSON.stringify(tracks)};`)
assert(blockIds.size <= 65536)
writeFileSync(join(out, 'avatar-blocks.bin'), Uint8Array.from(blocks))
assert(GRID === 32 && rowIds.size <= 65536 && lookup.size <= 256)
source.push(`const PALETTES: &[[u32; ${lookup.size}]] = &${JSON.stringify(palettes)};`)
writeFileSync(join(out, 'avatar-rows.bin'), Uint8Array.from(rows))
writeFileSync(join(out, 'avatars.bin'), Uint8Array.from(atlas))
writeFileSync(join(out, 'design.rs'), source.join('\n'))
