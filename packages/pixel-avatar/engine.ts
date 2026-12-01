// Pixel avatar engine: shapes are rasterized every frame onto a small grid, so
// squash, stretch and hops snap to whole pixels like a hand-drawn sprite.
import { type AvatarColor, avatarColors } from './palette.ts'

// Stable seeded generation shared by all clients.
function seedRandom(seed: string): () => number {
  let a = 2166136261
  for (const ch of seed) a = Math.imul(a ^ ch.codePointAt(0)!, 16777619)
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let n = Math.imul(a ^ (a >>> 15), 1 | a)
    n ^= n + Math.imul(n ^ (n >>> 7), 61 | n)
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296
  }
}

export const GRID = 32

type Mask = (u: number, v: number) => 0 | 1 | 2 // 0 empty, 1 body, 2 second tone

interface ShapeDef {
  label: string
  mask: Mask
  w: number // body box in pixels
  h: number
  face: number // eye row, in v (-1 top, 1 bottom)
  spread: number // eye distance from center, in u
  hi: [number, number] // highlight spot
  second?: 'cream' | 'dark' | 'spots'
}

const ellipse = (u: number, v: number, cx: number, cy: number, rx: number, ry: number) =>
  ((u - cx) / rx) ** 2 + ((v - cy) / ry) ** 2 <= 1

export const pixelShapes = {
  slime: {
    label: 'Slime',
    w: 22,
    h: 15,
    face: 0.15,
    spread: 0.2,
    hi: [-0.5, -0.45],
    mask: (u, v) => (Math.abs(u) ** 3 + ((1 - v) / 2) ** 2 <= 1 ? 1 : 0),
  },
  round: {
    label: 'Round',
    w: 19,
    h: 19,
    face: 0,
    spread: 0.22,
    hi: [-0.5, -0.5],
    mask: (u, v) => (u * u + v * v <= 1 ? 1 : 0),
  },
  bean: {
    label: 'Bean',
    w: 18,
    h: 21,
    face: 0.05,
    spread: 0.2,
    hi: [-0.35, -0.6],
    mask: (u, v) => {
      const a = -0.35
      const x = u * Math.cos(a) - v * Math.sin(a)
      const y = u * Math.sin(a) + v * Math.cos(a)
      return (x / (0.68 * (1 + 0.14 * y))) ** 2 + (y / 0.98) ** 2 <= 1 ? 1 : 0
    },
  },
  block: {
    label: 'Block',
    w: 19,
    h: 18,
    face: 0,
    spread: 0.22,
    hi: [-0.55, -0.55],
    mask: (u, v) => (u ** 4 + v ** 4 <= 1 ? 1 : 0),
  },
  ghost: {
    label: 'Ghost',
    w: 18,
    h: 21,
    face: -0.15,
    spread: 0.22,
    hi: [-0.5, -0.6],
    mask: (u, v) => {
      if (Math.abs(u) > 1) return 0
      if (v < -0.1) return ellipse(u, v, 0, -0.1, 1, 0.9) ? 1 : 0
      const scallop = 0.78 + 0.22 * Math.abs(Math.cos(((u + 1) * Math.PI * 3) / 2))
      return v <= scallop ? 1 : 0
    },
  },
  cat: {
    label: 'Cat',
    w: 22,
    h: 19,
    face: 0.2,
    spread: 0.2,
    hi: [-0.45, -0.2],
    mask: (u, v) => {
      if (Math.abs(u) ** 2.6 + Math.abs((v - 0.2) / 0.8) ** 2.6 <= 1) return 1
      const ear = Math.abs(Math.abs(u) - 0.62)
      return v >= -1 && v < -0.3 && ear <= (v + 1) * 0.42 ? 1 : 0
    },
  },
  bunny: {
    label: 'Bunny',
    w: 18,
    h: 23,
    face: 0.45,
    spread: 0.24,
    hi: [-0.5, 0.05],
    mask: (u, v) => {
      if (ellipse(u, v, 0, 0.38, 0.98, 0.62)) return 1
      const inner = ellipse(Math.abs(u), v, 0.36, -0.52, 0.08, 0.32)
      if (inner) return 2
      return ellipse(Math.abs(u), v, 0.36, -0.5, 0.2, 0.48) ? 1 : 0
    },
    second: 'cream',
  },
  mushroom: {
    label: 'Mushroom',
    w: 23,
    h: 21,
    face: 0.55,
    spread: 0.13,
    hi: [-0.55, -0.55],
    mask: (u, v) => {
      if (v < 0.12) {
        if (!ellipse(u, v, 0, 0.12, 1, 1.12)) return 0
        const spot =
          ellipse(u, v, -0.45, -0.35, 0.16, 0.18) ||
          ellipse(u, v, 0.3, -0.62, 0.14, 0.14) ||
          ellipse(u, v, 0.62, -0.08, 0.13, 0.13)
        return spot ? 2 : 1
      }
      return Math.abs(u) <= 0.5 - (v - 0.12) * 0.05 && v <= 1 ? 2 : 0
    },
    second: 'cream',
  },
  onigiri: {
    label: 'Onigiri',
    w: 21,
    h: 19,
    face: 0.1,
    spread: 0.17,
    hi: [-0.15, -0.55],
    mask: (u, v) => {
      const t = (v + 1) / 2
      if (Math.abs(u) > 0.18 + 0.86 * t || Math.abs(u) ** 4 + v ** 4 > 1.05) return 0
      return v > 0.5 && Math.abs(u) < 0.36 ? 2 : 1
    },
    second: 'dark',
  },
} satisfies Record<string, ShapeDef>

export const pixelFaces = {
  dot: { label: 'Dot', eye: ['##', '##'] },
  tall: { label: 'Tall', eye: ['#', '#', '#'] },
  happy: { label: 'Happy', eye: ['.#.', '#.#'] },
  sleepy: { label: 'Sleepy', eye: ['###'] },
  dizzy: { label: 'Dizzy', eye: ['#.#', '.#.', '#.#'] },
  surprised: { label: 'Wow', eye: ['.#.', '#.#', '.#.'] },
  love: { label: 'Love', eye: ['h.h', 'hhh', '.h.'] },
  wink: { label: 'Wink', eye: ['##', '##'], right: ['#..', '.#.', '#..'] },
  sparkle: { label: 'Sparkle', eye: ['##', 'w#'] },
} as const satisfies Record<
  string,
  { label: string; eye: readonly string[]; right?: readonly string[] }
>

export const pixelAnimations = {
  idle: 'Breathe',
  bounce: 'Bounce',
  jelly: 'Jelly',
  float: 'Float',
  peek: 'Look around',
  nervous: 'Nervous',
  sleep: 'Sleep',
  still: 'Still',
} as const

export const pixelAccessories = {
  none: 'None',
  sprout: 'Sprout',
  antenna: 'Antenna',
  drops: 'Drops',
  crown: 'Crown',
  halo: 'Halo',
  bow: 'Bow',
} as const

export type PixelShape = keyof typeof pixelShapes
export type PixelFace = keyof typeof pixelFaces
export type PixelAnimation = keyof typeof pixelAnimations
export type PixelAccessory = keyof typeof pixelAccessories

export interface PixelAvatar {
  name: string
  seed: string
  shape: PixelShape
  color: AvatarColor
  face: PixelFace
  animation: PixelAnimation
  accessory: PixelAccessory
  blush: boolean
  outline: boolean
}

const names = [
  'Wren',
  'Mochi',
  'Pip',
  'Tofu',
  'Bean',
  'Nori',
  'Kiwi',
  'Momo',
  'Puff',
  'Dumpling',
  'Boba',
  'Sprig',
  'Pebble',
  'Yuzu',
  'Taro',
  'Miso',
  'Fig',
  'Clover',
  'Bao',
  'Lumi',
]

export function randomPixelAvatar(seed: string): PixelAvatar {
  const random = seedRandom(seed)
  const pick = <T extends object>(o: T) => {
    const keys = Object.keys(o) as (keyof T)[]
    return keys[Math.floor(random() * keys.length)]!
  }
  const accessory = random() < 0.45 ? 'none' : pick(pixelAccessories)
  return {
    name: names[Math.floor(random() * names.length)]!,
    seed,
    shape: pick(pixelShapes),
    color: pick(avatarColors),
    face: pick(pixelFaces),
    animation: random() < 0.35 ? 'idle' : pick(pixelAnimations),
    accessory,
    blush: random() < 0.75,
    outline: random() < 0.25,
  }
}

function hex(color: string): [number, number, number] {
  const n = parseInt(color.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function mix(a: string, b: string, t: number): string {
  const [x, y] = [hex(a), hex(b)]
  return (
    '#' +
    x
      .map((c, i) =>
        Math.round(c + (y[i]! - c) * t)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}

export interface Pose {
  dx: number
  dy: number
  sx: number
  sy: number
  lookX: number
  closed: boolean
  zz: number // 0..1 phase of the rising Z, -1 for none
  sweat: boolean
  power: number // loading power-up time in ms, -1 for none
  flash: boolean
}

function blinking(t: number, phase: number) {
  const p = (t + phase) % 3600
  return p > 3450 || (phase % 3 < 1 && p > 3200 && p < 3300)
}

/** Pose for a moment in ms; `boop` is 0..1 progress of a click reaction, or -1. */
export function samplePose(
  animation: PixelAnimation,
  t: number,
  phase = 0,
  boop = -1,
  loading = false,
): Pose {
  if (loading) return loadingPose(t)
  const s = (t + phase) / 1000
  const pose: Pose = {
    dx: 0,
    dy: 0,
    sx: 1,
    sy: 1,
    lookX: 0,
    closed: blinking(t, phase),
    zz: -1,
    sweat: false,
    power: -1,
    flash: false,
  }
  switch (animation) {
    case 'idle': {
      const b = Math.sin(s * 3)
      pose.sx = 1 - b * 0.03
      pose.sy = 1 + b * 0.05
      break
    }
    case 'bounce': {
      const p = (s * 1.4) % 1
      const air = Math.sin(Math.min(1, p / 0.75) * Math.PI)
      pose.dy = -Math.round(air * 6)
      if (p > 0.75) {
        const land = Math.sin(((p - 0.75) / 0.25) * Math.PI)
        pose.sx = 1 + land * 0.14
        pose.sy = 1 - land * 0.16
      } else {
        pose.sy = 1 + air * 0.06
        pose.sx = 1 - air * 0.04
      }
      break
    }
    case 'jelly': {
      const w = Math.sin(s * 8) * (0.5 + 0.5 * Math.sin(s * 1.3) ** 2)
      pose.sx = 1 + w * 0.1
      pose.sy = 1 - w * 0.1
      break
    }
    case 'float':
      pose.dy = Math.round(Math.sin(s * 2.2) * 2) - 1
      break
    case 'peek':
      pose.lookX = [0, -1, 0, 1][Math.floor(s / 0.9) % 4]!
      pose.sy = 1 + Math.sin(s * 3) * 0.03
      break
    case 'nervous':
      pose.dx = Math.floor(s * 14) % 2
      pose.sweat = true
      break
    case 'sleep':
      pose.closed = true
      pose.sy = 1 + Math.sin(s * 1.4) * 0.06
      pose.sx = 1 - Math.sin(s * 1.4) * 0.03
      pose.zz = (s * 0.5) % 1
      break
    case 'still':
      pose.closed = false
      break
  }
  if (boop >= 0 && boop < 1) {
    const e = Math.sin(boop * Math.PI)
    pose.dy -= Math.round(e * 5)
    pose.sx += boop < 0.25 ? 0.12 * Math.sin((boop / 0.25) * Math.PI) : -e * 0.05
    pose.sy -= boop < 0.25 ? 0.12 * Math.sin((boop / 0.25) * Math.PI) : -e * 0.08
    pose.closed = boop > 0.2 && boop < 0.8
  }
  return pose
}

// Stable per-pixel randomness, so the flames flicker per frame but never strobe randomly per paint.
function noise(a: number, b: number, c = 0) {
  let n = Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 2147483647)
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}

// Power-up: hovering, trembling with rage, charging until it flashes.
function loadingPose(t: number): Pose {
  const f = Math.floor(t / 83)
  const pulse = Math.sin(t / 70)
  const jitter = noise(f, 1)
  return {
    dx: jitter < 0.33 ? -1 : jitter < 0.66 ? 0 : 1,
    dy: noise(f, 2) < 0.5 ? -2 : -3,
    sx: 1 + pulse * 0.04,
    sy: 1.03 - pulse * 0.04,
    lookX: 0,
    closed: false,
    zz: -1,
    sweat: false,
    power: t,
    flash: t % 1400 > 1250,
  }
}

const INK = '#1b1722'
const BLUSH = '#ff8f8f'

/** Draws one frame into a GRID×GRID array of css colors (null = transparent). */
export function renderPixels(avatar: PixelAvatar, pose: Pose): (string | null)[] {
  const shape: ShapeDef = pixelShapes[avatar.shape]
  const palette = avatarColors[avatar.color] ?? avatarColors.mint
  const px: (string | null)[] = new Array(GRID * GRID).fill(null)
  const kind = new Uint8Array(GRID * GRID)
  const w = Math.round(shape.w * pose.sx)
  const h = Math.round(shape.h * pose.sy)
  const left = Math.round((GRID - w) / 2) + pose.dx
  // Tall bodies must not lose an ear when hopping; leave room for top accessories.
  const headroom =
    avatar.accessory === 'halo' || avatar.accessory === 'antenna' || avatar.accessory === 'sprout'
      ? 5
      : avatar.outline
        ? 1
        : 0
  const bottom = Math.min(GRID - 1, Math.max(h + headroom, GRID - 4 + pose.dy))
  const top = bottom - h
  const at = (x: number, y: number) =>
    x < 0 || y < 0 || x >= GRID || y >= GRID ? 0 : kind[y * GRID + x]!
  const toU = (x: number) => ((x + 0.5 - left) / w) * 2 - 1
  const toV = (y: number) => ((y + 0.5 - top) / h) * 2 - 1
  const fromU = (u: number) => Math.floor(left + ((u + 1) / 2) * w)
  const fromV = (v: number) => Math.floor(top + ((v + 1) / 2) * h)

  for (let y = Math.max(0, top); y < Math.min(GRID, bottom); y++)
    for (let x = Math.max(0, left); x < Math.min(GRID, left + w); x++)
      kind[y * GRID + x] = shape.mask(toU(x), toV(y))

  const second =
    shape.second === 'dark'
      ? ['#2c3a35', '#1f2a26']
      : shape.second === 'cream'
        ? ['#fff4e2', '#e9d2b4']
        : [palette.light, palette.base]
  for (let y = 0; y < GRID; y++)
    for (let x = 0; x < GRID; x++) {
      const k = at(x, y)
      if (!k) continue
      const base = k === 2 ? second[0]! : palette.base
      const shade = k === 2 ? second[1]! : palette.shade
      let c = base
      if (!at(x, y - 1)) c = k === 2 ? base : palette.light
      if (!at(x + 1, y) || !at(x, y + 1) || !at(x, y + 2)) c = shade
      px[y * GRID + x] = c
    }

  if (pose.flash) {
    const flashed = new Map<string, string>()
    for (let i = 0; i < px.length; i++) {
      const color = px[i]
      if (!color) continue
      let next = flashed.get(color)
      if (!next) {
        next = mix(color, '#fff7c2', 0.55)
        flashed.set(color, next)
      }
      px[i] = next
    }
  }

  const hx = fromU(shape.hi[0])
  const hy = fromV(shape.hi[1])
  const shine = mix(palette.light, '#ffffff', 0.55)
  for (const [x, y] of [
    [hx, hy],
    [hx + 1, hy],
    [hx, hy + 1],
  ] as const)
    if (at(x, y) === 1) px[y * GRID + x] = shine

  const put = (x: number, y: number, c: string) => {
    if (x >= 0 && y >= 0 && x < GRID && y < GRID) px[y * GRID + x] = c
  }
  const sprite = (
    rows: readonly string[],
    cx: number,
    cy: number,
    colors: Record<string, string>,
  ) => {
    const ox = cx - Math.floor(rows[0]!.length / 2)
    const oy = cy - Math.floor(rows.length / 2)
    rows.forEach((row, j) =>
      [...row].forEach((ch, i) => colors[ch] && put(ox + i, oy + j, colors[ch]!)),
    )
  }

  // Face
  const face = pixelFaces[avatar.face]
  const keepOpen = avatar.face === 'sleepy' || avatar.face === 'dizzy' || avatar.face === 'happy'
  const eyeY = fromV(shape.face)
  const spread = Math.max(3, Math.round(shape.spread * w))
  const cx = Math.floor(left + w / 2) + pose.lookX
  const eyeColors = { '#': INK, h: '#ff4d7a', w: '#ffffff' }
  for (const side of [-1, 1]) {
    const ex = cx + side * spread
    const angry = side < 0 ? ['#.', '##'] : ['.#', '##'] // brows slope down toward the center
    const rows =
      pose.power >= 0
        ? angry
        : pose.closed && !keepOpen
          ? ['##']
          : side > 0 && 'right' in face
            ? face.right
            : face.eye
    sprite(rows, ex, eyeY, eyeColors)
    if (avatar.blush) {
      put(ex - 1 + side, eyeY + 1, BLUSH)
      put(ex + side, eyeY + 1, BLUSH)
    }
  }

  // Outline goes around everything drawn so far, so ears and accessories share it.
  const outline = () => {
    const ink = mix(palette.shade, '#000000', 0.55)
    const filled = px.map((c) => c !== null)
    for (let y = 0; y < GRID; y++)
      for (let x = 0; x < GRID; x++) {
        if (filled[y * GRID + x]) continue
        const i = y * GRID + x
        const near =
          (x > 0 && filled[i - 1]) ||
          (x < GRID - 1 && filled[i + 1]) ||
          (y > 0 && filled[i - GRID]) ||
          (y < GRID - 1 && filled[i + GRID])
        if (near) px[y * GRID + x] = ink
      }
  }

  // Accessories anchor on the top of the head at the center column.
  let headY = top
  while (headY < bottom && !at(cx, headY)) headY++
  const leaf = '#6fcf57'
  const leafDark = '#3f9a3a'
  const gold = '#ffd23f'
  switch (avatar.accessory) {
    case 'sprout':
      sprite(['ll..', 'lLl.', '.lL.', '..s.', '..s.'], cx, headY - 3, {
        l: leaf,
        L: leafDark,
        s: leafDark,
      })
      break
    case 'antenna':
      sprite(['.r.', 'rRr', '.r.', '.s.', '.s.', '.s.'], cx + 1, headY - 3, {
        r: '#ff6b6b',
        R: '#ffb3b3',
        s: INK,
      })
      break
    case 'drops':
      sprite(['.b..b', 'bbb.b', 'bBb..'], fromU(0.55), headY - 1, { b: '#5aa9ff', B: '#bfe0ff' })
      break
    case 'crown':
      sprite(['g.g.g', 'ggggg', 'gRgRg'], cx, headY - 2, { g: gold, R: '#ff5c8a' })
      break
    case 'halo':
      sprite(['.yyyyy.', 'y.....y', '.yyyyy.'], cx, headY - 4, { y: gold })
      break
    case 'bow':
      sprite(['pp.pp', 'pPpPp', 'pp.pp'], fromU(0.45), headY + 1, { p: '#ff7eb6', P: '#c2407e' })
      break
  }
  if (avatar.outline) outline()

  if (pose.power >= 0) powerAura(px, pose.power)
  if (pose.sweat)
    sprite(['.b', 'bb', 'bB'], fromU(0.85), fromV(-0.45), { b: '#5aa9ff', B: '#d6ecff' })
  if (pose.zz >= 0) {
    const z = mix(palette.light, '#ffffff', 0.4)
    const rise = Math.round(pose.zz * 6)
    sprite(['zzz', '.z.', 'zzz'], fromU(0.85) + Math.round(pose.zz * 2), top - rise, { z })
    if (pose.zz > 0.5) sprite(['zz', 'zz'], fromU(0.85) + 4, top - rise - 4, { z })
  }
  return px
}

const AURA = ['#fffbe0', '#ffe55c', '#ffc22e', '#ff8a1f'] // core to tip

/** Golden flame aura, rising sparks and lightning, painted only where nothing is drawn. */
function powerAura(px: (string | null)[], t: number) {
  const f = Math.floor(t / 83)
  const filled = px.map((c) => c !== null)
  const isFilled = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < GRID && y < GRID && filled[y * GRID + x]
  const put = (x: number, y: number, c: string) => {
    if (x >= 0 && y >= 0 && x < GRID && y < GRID && !px[y * GRID + x]) px[y * GRID + x] = c
  }
  const shade = (step: number, length: number) =>
    AURA[Math.min(3, Math.floor((step / Math.max(1, length)) * 4))]!

  // Flames lick upward from every column's top edge, taller in the middle.
  let minX = GRID
  let maxX = -1
  for (let x = 0; x < GRID; x++)
    for (let y = 0; y < GRID; y++)
      if (filled[y * GRID + x]) {
        minX = Math.min(minX, x)
        maxX = Math.max(maxX, x)
        break
      }
  const mid = (minX + maxX) / 2
  const half = Math.max(1, (maxX - minX) / 2)
  for (let x = minX - 1; x <= maxX + 1; x++) {
    let top = 0
    while (top < GRID && !isFilled(x, top) && !isFilled(x - 1, top) && !isFilled(x + 1, top)) top++
    if (top >= GRID) continue
    const center = 1 - Math.abs(x - mid) / (half + 1)
    const length = Math.round(2 + center * 5 + noise(x, f) * 4)
    for (let i = 1; i <= length; i++) put(x, top - i, shade(i, length))
  }
  // Sides burn too, flaring outward a pixel or two.
  for (let y = 0; y < GRID; y++) {
    let first = 0
    while (first < GRID && !filled[y * GRID + first]) first++
    if (first === GRID) continue
    let last = GRID - 1
    while (!filled[y * GRID + last]) last--
    for (const [edge, dir] of [
      [first, -1],
      [last, 1],
    ] as const) {
      const length = 1 + Math.floor(noise(y, f, dir + 2) * 3)
      for (let i = 1; i <= length; i++)
        put(edge + dir * i, y - (i > 1 ? 1 : 0), shade(i + 1, length + 1))
    }
  }
  // Sparks rising past the body.
  for (let i = 0; i < 7; i++) {
    const cycle = Math.floor((t / 1000 + i * 0.37) / 0.9)
    const p = ((t / 1000 + i * 0.37) % 0.9) / 0.9
    const x = Math.round(minX - 3 + noise(i, cycle, 7) * (maxX - minX + 6))
    const y = Math.round(GRID - 2 - p * (GRID - 2))
    put(x, y, p < 0.5 ? '#ffffff' : AURA[1]!)
    if (p < 0.6) put(x, y + 1, AURA[2]!)
  }
  // Now and then a crackle of lightning.
  if (noise(f, 9) > 0.6) {
    let x = noise(f, 10) < 0.5 ? minX - 2 : maxX + 2
    let y = 6 + Math.floor(noise(f, 11) * 14)
    for (let i = 0; i < 6; i++) {
      put(x, y, '#c8f4ff')
      y += 1
      x += i % 2 ? 1 : -1
      if (y >= GRID || x < 0 || x >= GRID) break
    }
  }
}
