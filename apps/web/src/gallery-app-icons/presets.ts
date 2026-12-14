import { randomPixelAvatar } from '../lib/pixel-avatar/engine.ts'
import type { PixelAvatar } from '../lib/pixel-avatar/engine.ts'

export type IconBackdropStyle = 'solid' | 'gradient' | 'radial' | 'grid'
export type IconFrameShape = 'squircle' | 'rounded' | 'circle' | 'none'

export type IconBackdropPreset = {
  id: string
  label: string
  bg: string
  bg2: string
  gridColor: string
  dark: boolean
}

/** Hand-drawn sprite (≤16×16): each char maps to a palette color; unknown chars are transparent. */
export type PixelSprite = {
  rows: readonly string[]
  palette: Readonly<Record<string, string>>
}

export type IconConfig = {
  avatar: PixelAvatar
  /** When set, rendered instead of the avatar engine output. */
  sprite?: PixelSprite
  backdropId: string
  backdropStyle: IconBackdropStyle
  frame: IconFrameShape
  scale: number // 0.65 .. 1.05
  offsetY: number // -12 .. 12 (in % of icon)
  shadow: boolean
  gloss: boolean
}

export type CuratedIconPreset = {
  id: string
  title: string
  tagline: string
  badge: string
  config: IconConfig
}

export const BACKDROP_PRESETS: readonly IconBackdropPreset[] = [
  {
    id: 'cream',
    label: 'Warm Cream',
    bg: '#f5f1ea',
    bg2: '#e9e0d2',
    gridColor: 'rgba(60, 48, 36, 0.06)',
    dark: false,
  },
  {
    id: 'obsidian',
    label: 'Obsidian',
    bg: '#1c1b22',
    bg2: '#111016',
    gridColor: 'rgba(255, 255, 255, 0.06)',
    dark: true,
  },
  {
    id: 'midnight',
    label: 'Midnight',
    bg: '#1d2238',
    bg2: '#101426',
    gridColor: 'rgba(170, 195, 255, 0.08)',
    dark: true,
  },
  {
    id: 'espresso',
    label: 'Espresso',
    bg: '#2b211c',
    bg2: '#1b1411',
    gridColor: 'rgba(255, 224, 196, 0.07)',
    dark: true,
  },
  {
    id: 'forest',
    label: 'Deep Forest',
    bg: '#182b24',
    bg2: '#0f1d18',
    gridColor: 'rgba(157, 235, 195, 0.08)',
    dark: true,
  },
  {
    id: 'mint-mist',
    label: 'Mint Mist',
    bg: '#e3f9ef',
    bg2: '#c5f0dc',
    gridColor: 'rgba(37, 151, 111, 0.08)',
    dark: false,
  },
  {
    id: 'lilac-mist',
    label: 'Lilac Cloud',
    bg: '#f1e7fc',
    bg2: '#dfd0f7',
    gridColor: 'rgba(121, 68, 178, 0.08)',
    dark: false,
  },
  {
    id: 'peach-milk',
    label: 'Peach Milk',
    bg: '#fff0e6',
    bg2: '#fde0cc',
    gridColor: 'rgba(213, 106, 76, 0.08)',
    dark: false,
  },
  {
    id: 'sky-milk',
    label: 'Sky Milk',
    bg: '#e8f6ff',
    bg2: '#cdeaff',
    gridColor: 'rgba(50, 137, 193, 0.08)',
    dark: false,
  },
  {
    id: 'butter-milk',
    label: 'Butter Cream',
    bg: '#fff8dc',
    bg2: '#fbeeb4',
    gridColor: 'rgba(200, 151, 36, 0.09)',
    dark: false,
  },
  {
    id: 'rose-milk',
    label: 'Rose Milk',
    bg: '#ffeaf3',
    bg2: '#fcd3e5',
    gridColor: 'rgba(189, 68, 126, 0.08)',
    dark: false,
  },
  {
    id: 'plum',
    label: 'Plum Ink',
    bg: '#2a1d36',
    bg2: '#191023',
    gridColor: 'rgba(211, 168, 245, 0.08)',
    dark: true,
  },
  {
    id: 'white',
    label: 'Pure White',
    bg: '#ffffff',
    bg2: '#f2f3f5',
    gridColor: 'rgba(0, 0, 0, 0.05)',
    dark: false,
  },
  {
    id: 'transparent',
    label: 'Transparent',
    bg: 'transparent',
    bg2: 'transparent',
    gridColor: 'transparent',
    dark: false,
  },
] as const

export function getBackdropPreset(id: string): IconBackdropPreset {
  return BACKDROP_PRESETS.find((b) => b.id === id) ?? BACKDROP_PRESETS[0]!
}

const CUTE_FACES: PixelAvatar['face'][] = [
  'sparkle',
  'happy',
  'wink',
  'dot',
  'tall',
  'love',
  'surprised',
]
const CUTE_BACKDROPS = [
  'cream',
  'obsidian',
  'midnight',
  'espresso',
  'forest',
  'mint-mist',
  'lilac-mist',
  'peach-milk',
  'sky-milk',
  'butter-milk',
  'rose-milk',
  'plum',
]
const CUTE_STYLES: IconBackdropStyle[] = ['gradient', 'radial', 'grid', 'solid']

export function createRandomIconConfig(seed = crypto.randomUUID().slice(0, 8)): IconConfig {
  const base = randomPixelAvatar(seed)
  const hash = Array.from(seed).reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, 7)

  return {
    avatar: {
      ...base,
      face: CUTE_FACES[hash % CUTE_FACES.length]!,
      blush: true,
      outline: true,
    },
    backdropId: CUTE_BACKDROPS[(hash >>> 3) % CUTE_BACKDROPS.length]!,
    backdropStyle: CUTE_STYLES[(hash >>> 7) % CUTE_STYLES.length]!,
    frame: 'squircle',
    scale: 0.88,
    offsetY: 2,
    shadow: true,
    gloss: true,
  }
}

export { CURATED_ICON_PRESETS } from './curated.ts'
