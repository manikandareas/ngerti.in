import {

  randomPixelAvatar
} from '../lib/pixel-avatar/engine.ts'
import type {PixelAvatar} from '../lib/pixel-avatar/engine.ts';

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

function makeAvatar(
  seed: string,
  name: string,
  shape: PixelAvatar['shape'],
  color: PixelAvatar['color'],
  face: PixelAvatar['face'],
  accessory: PixelAvatar['accessory'],
  blush = true,
  outline = true,
  animation: PixelAvatar['animation'] = 'idle',
): PixelAvatar {
  return { name, seed, shape, color, face, animation, accessory, blush, outline }
}

export const CURATED_ICON_PRESETS: readonly CuratedIconPreset[] = [
  {
    id: 'mochi-sprout',
    title: 'Mochi Sprout',
    tagline: 'Fresh mint slime with a little idea sprout',
    badge: 'Signature',
    config: {
      avatar: makeAvatar('ng-mochi-sprout', 'Mochi', 'slime', 'mint', 'sparkle', 'sprout'),
      backdropId: 'cream',
      backdropStyle: 'gradient',
      frame: 'squircle',
      scale: 0.9,
      offsetY: 2,
      shadow: true,
      gloss: true,
    },
  },
  {
    id: 'boba-cat',
    title: 'Boba Cat',
    tagline: 'Cheeky tangerine cat giving a playful wink',
    badge: 'Playful',
    config: {
      avatar: makeAvatar('ng-boba-cat', 'Boba', 'cat', 'tangerine', 'wink', 'none'),
      backdropId: 'espresso',
      backdropStyle: 'radial',
      frame: 'squircle',
      scale: 0.9,
      offsetY: 1,
      shadow: true,
      gloss: true,
    },
  },
  {
    id: 'nori-crown',
    title: 'Royal Onigiri',
    tagline: 'Happy pearl onigiri wearing a tiny golden crown',
    badge: 'Cute',
    config: {
      avatar: makeAvatar('ng-nori-crown', 'Nori', 'onigiri', 'pearl', 'happy', 'crown'),
      backdropId: 'obsidian',
      backdropStyle: 'gradient',
      frame: 'squircle',
      scale: 0.88,
      offsetY: 3,
      shadow: true,
      gloss: true,
    },
  },
  {
    id: 'lumi-ghost',
    title: 'Lumi Ghost',
    tagline: 'Friendly lavender ghost with a glowing halo',
    badge: 'Cozy',
    config: {
      avatar: makeAvatar('ng-lumi-ghost', 'Lumi', 'ghost', 'lavender', 'sparkle', 'halo'),
      backdropId: 'midnight',
      backdropStyle: 'radial',
      frame: 'squircle',
      scale: 0.88,
      offsetY: 3,
      shadow: true,
      gloss: true,
    },
  },
  {
    id: 'momo-bunny',
    title: 'Momo Bunny',
    tagline: 'Bubblegum bunny with a cute ribbon bow',
    badge: 'Sweet',
    config: {
      avatar: makeAvatar('ng-momo-bunny', 'Momo', 'bunny', 'blush', 'happy', 'bow'),
      backdropId: 'rose-milk',
      backdropStyle: 'gradient',
      frame: 'squircle',
      scale: 0.88,
      offsetY: 1,
      shadow: true,
      gloss: true,
    },
  },
  {
    id: 'pip-bot',
    title: 'Pip Bot',
    tagline: 'Sky-blue retro block buddy with a live antenna',
    badge: 'Agent',
    config: {
      avatar: makeAvatar('ng-pip-bot', 'Pip', 'block', 'sky', 'sparkle', 'antenna'),
      backdropId: 'midnight',
      backdropStyle: 'grid',
      frame: 'squircle',
      scale: 0.88,
      offsetY: 3,
      shadow: true,
      gloss: true,
    },
  },
  {
    id: 'toadstool-pop',
    title: 'Coral Shroom',
    tagline: 'Spotted coral mushroom with classic dot eyes',
    badge: 'Iconic',
    config: {
      avatar: makeAvatar('ng-coral-shroom', 'Pebble', 'mushroom', 'melon', 'dot', 'none'),
      backdropId: 'cream',
      backdropStyle: 'radial',
      frame: 'squircle',
      scale: 0.88,
      offsetY: 1,
      shadow: true,
      gloss: true,
    },
  },
  {
    id: 'yuzu-bean',
    title: 'Yuzu Bean',
    tagline: 'Sunny butter bean sprouting fresh thoughts',
    badge: 'Warm',
    config: {
      avatar: makeAvatar('ng-yuzu-bean', 'Yuzu', 'bean', 'butter', 'happy', 'sprout'),
      backdropId: 'plum',
      backdropStyle: 'gradient',
      frame: 'squircle',
      scale: 0.88,
      offsetY: 3,
      shadow: true,
      gloss: true,
    },
  },
  {
    id: 'starry-cat',
    title: 'Starry Cat',
    tagline: 'Periwinkle iris cat with sparkling eyes & halo',
    badge: 'Dreamy',
    config: {
      avatar: makeAvatar('ng-starry-cat', 'Wren', 'cat', 'iris', 'sparkle', 'halo'),
      backdropId: 'obsidian',
      backdropStyle: 'radial',
      frame: 'squircle',
      scale: 0.88,
      offsetY: 3,
      shadow: true,
      gloss: true,
    },
  },
  {
    id: 'matcha-slime',
    title: 'Matcha Mochi',
    tagline: 'Tall-eyed matcha blob with lively little drops',
    badge: 'Quirky',
    config: {
      avatar: makeAvatar('ng-matcha-slime', 'Sprig', 'slime', 'matcha', 'tall', 'drops'),
      backdropId: 'forest',
      backdropStyle: 'grid',
      frame: 'squircle',
      scale: 0.9,
      offsetY: 2,
      shadow: true,
      gloss: true,
    },
  },
  {
    id: 'peach-ghost',
    title: 'Peach Boo',
    tagline: 'Winking peach ghost with a tiny green sprout',
    badge: 'Charming',
    config: {
      avatar: makeAvatar('ng-peach-boo', 'Bao', 'ghost', 'peach', 'wink', 'sprout'),
      backdropId: 'peach-milk',
      backdropStyle: 'gradient',
      frame: 'squircle',
      scale: 0.88,
      offsetY: 3,
      shadow: true,
      gloss: true,
    },
  },
  {
    id: 'aqua-bot',
    title: 'Aqua Cube',
    tagline: 'Cheerful aqua cube with an antenna on crisp mist',
    badge: 'Crisp',
    config: {
      avatar: makeAvatar('ng-aqua-cube', 'Tofu', 'block', 'aqua', 'happy', 'antenna'),
      backdropId: 'sky-milk',
      backdropStyle: 'grid',
      frame: 'squircle',
      scale: 0.88,
      offsetY: 3,
      shadow: true,
      gloss: true,
    },
  },
  {
    id: 'honey-bunny',
    title: 'Honey Bun',
    tagline: 'Golden honey bunny with sparkling eyes & crown',
    badge: 'Royal',
    config: {
      avatar: makeAvatar('ng-honey-bun', 'Clover', 'bunny', 'oat', 'sparkle', 'crown'),
      backdropId: 'espresso',
      backdropStyle: 'gradient',
      frame: 'squircle',
      scale: 0.86,
      offsetY: 3,
      shadow: true,
      gloss: true,
    },
  },
  {
    id: 'lilac-love',
    title: 'Taro Heart',
    tagline: 'Round lilac puff with heart eyes & golden crown',
    badge: 'Lovely',
    config: {
      avatar: makeAvatar('ng-taro-heart', 'Taro', 'round', 'lilac', 'love', 'crown'),
      backdropId: 'lilac-mist',
      backdropStyle: 'radial',
      frame: 'squircle',
      scale: 0.88,
      offsetY: 3,
      shadow: true,
      gloss: true,
    },
  },
  {
    id: 'mint-onigiri',
    title: 'Seafoam Nori',
    tagline: 'Surprised seafoam onigiri with a tiny sprout',
    badge: 'Goofy',
    config: {
      avatar: makeAvatar('ng-seafoam-nori', 'Kiwi', 'onigiri', 'seafoam', 'surprised', 'sprout'),
      backdropId: 'forest',
      backdropStyle: 'radial',
      frame: 'squircle',
      scale: 0.88,
      offsetY: 3,
      shadow: true,
      gloss: true,
    },
  },
  {
    id: 'rose-slime',
    title: 'Berry Puff',
    tagline: 'Winking rose slime topped with a playful bow',
    badge: 'Pop',
    config: {
      avatar: makeAvatar('ng-berry-puff', 'Puff', 'slime', 'rose', 'wink', 'bow'),
      backdropId: 'cream',
      backdropStyle: 'gradient',
      frame: 'squircle',
      scale: 0.9,
      offsetY: 2,
      shadow: true,
      gloss: true,
    },
  },
] as const

const CUTE_FACES: PixelAvatar['face'][] = ['sparkle', 'happy', 'wink', 'dot', 'tall', 'love', 'surprised']
const CUTE_BACKDROPS = ['cream', 'obsidian', 'midnight', 'espresso', 'forest', 'mint-mist', 'lilac-mist', 'peach-milk', 'sky-milk', 'butter-milk', 'rose-milk', 'plum']
const CUTE_STYLES: IconBackdropStyle[] = ['gradient', 'radial', 'grid', 'solid']

export function createRandomIconConfig(seed = Math.random().toString(36).slice(2, 10)): IconConfig {
  const base = randomPixelAvatar(seed)
  const hash = [...seed].reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, 7)

  return {
    avatar: {
      ...base,
      face: CUTE_FACES[hash % CUTE_FACES.length]!,
      blush: true,
      outline: true,
    },
    backdropId: CUTE_BACKDROPS[(hash >> 3) % CUTE_BACKDROPS.length]!,
    backdropStyle: CUTE_STYLES[(hash >> 7) % CUTE_STYLES.length]!,
    frame: 'squircle',
    scale: 0.88,
    offsetY: 2,
    shadow: true,
    gloss: true,
  }
}
