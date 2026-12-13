import {
  hexToChannels,
  themes

} from '../../../../packages/design-tokens/src/tokens.mjs'
import type {Theme} from '../../../../packages/design-tokens/src/tokens.mjs';

export type Mode = 'light' | 'dark'

// Comparison palettes inherit the shared surfaces and change only their own tones.
const paper = {
  ...themes.light,
  'text.link': '#343434',
  'line.focus': '#606060',
  'data.1': '#505050',
}
const charcoal = {
  ...themes.dark,
  'surface.canvas': '#141414',
  'surface.sheet': '#1C1C1C',
  'surface.sunken': '#242424',
  'surface.raised': '#2C2C2C',
  'state.selected': { color: '#F5F5F5', alpha: 0.125 },
  'text.primary': '#F2F2F2',
  'text.secondary': '#B8B8B8',
  'text.tertiary': '#A2A2A2',
  'text.inverse': '#191919',
  'text.link': '#DEDEDE',
  'line.control': '#353535',
  'line.focus': '#BFBFBF',
  'action.primary': '#F5F5F5',
  'data.1': '#CDCDCD',
}

const ink = {
  ...themes.dark,
  'text.link': '#DEDEDE',
  'line.focus': '#BFBFBF',
  'data.1': '#CDCDCD',
}

type Palette = { name: string; accent?: string; light: Theme; dark: Theme }
export const monochromes: Palette[] = [
  {
    name: 'Paper + Ink',
    accent: themes.light['accent.primary'] as string,
    ...themes,
  },
  { name: 'Paper', light: paper, dark: charcoal },
  {
    name: 'Soft',
    light: {
      ...paper,
      'surface.canvas': '#F6F6F6',
      'surface.sheet': '#FCFCFC',
      'surface.sunken': '#EEEEEE',
      'state.selected': { color: '#303030', alpha: 0.065 },
      'text.primary': '#303030',
      'text.secondary': '#585858',
      'line.control': '#DFDFDF',
      'action.primary': '#494949',
    },
    dark: {
      ...charcoal,
      'surface.canvas': '#202020',
      'surface.sheet': '#262626',
      'surface.sunken': '#2D2D2D',
      'surface.raised': '#333333',
      'state.selected': { color: '#EEEEEE', alpha: 0.095 },
      'text.primary': '#E7E7E7',
      'text.tertiary': '#ADADAD',
      'line.control': '#454545',
      'action.primary': '#DADADA',
    },
  },
  {
    name: 'Ink',
    light: {
      ...paper,
      'surface.canvas': '#F1F1F1',
      'surface.sunken': '#EDEDED',
      'state.selected': { color: '#111111', alpha: 0.095 },
      'text.primary': '#141414',
      'text.secondary': '#434343',
      'text.tertiary': '#5A5A5A',
      'line.control': '#D3D3D3',
      'action.primary': '#171717',
    },
    dark: ink,
  },
]

// The favicon's main fill is #FF9C73. Deepen the same orange for white labels on light surfaces.
const light = {
  ...themes.light,
  'surface.canvas': '#EDEDED',
  'surface.sheet': '#FCFCFC',
  'surface.sunken': '#EBEBEB',
  'text.onattention': '#FFFFFF',
  'accent.primary': '#AD3E0D',
  'text.primary': '#191919',
  'text.secondary': '#464646',
  'text.tertiary': '#545454',
  'text.link': '#953509',
  'action.primary': '#AD3E0D',
  'line.focus': '#C54B12',
  'status.attention': '#AD3E0D',
  'data.1': '#AD3E0D',
}
const dark = {
  ...themes.dark,
  'surface.canvas': '#121212',
  'surface.sheet': '#1B1B1B',
  'surface.raised': '#282828',
  'surface.sunken': '#202020',
  'accent.primary': '#FF9C73',
  'text.primary': '#F7F7F7',
  'text.secondary': '#C6C6C6',
  'text.tertiary': '#ACACAC',
  'text.inverse': '#171717',
  'text.onattention': '#171717',
  'text.link': '#FFAC8A',
  'action.primary': '#FF9C73',
  'line.focus': '#FF9C73',
  'status.attention': '#FF9C73',
  'data.1': '#FF9C73',
}

export const comparisons: Palette[] = [
  { name: 'Neutral', light, dark },
  {
    name: 'Zinc',
    light: {
      ...light,
      'surface.canvas': '#EBECF0',
      'surface.sheet': '#FAFAFC',
      'surface.sunken': '#E6E7EB',
      'text.primary': '#191A1D',
      'line.control': '#CCCDD2',
      'action.primary': '#A93709',
    },
    dark: {
      ...dark,
      'surface.canvas': '#101114',
      'surface.sheet': '#1A1B1E',
      'surface.raised': '#27282C',
      'surface.sunken': '#202125',
      'line.control': '#404146',
      'action.primary': '#FF8C55',
    },
  },
  {
    name: 'Graphite',
    light: {
      ...light,
      'surface.canvas': '#E5E5E5',
      'surface.sheet': '#FFFFFF',
      'surface.sunken': '#E9E9E9',
      'text.primary': '#0E0E0E',
      'text.secondary': '#363636',
      'text.tertiary': '#494949',
      'line.control': '#BEBEBE',
      'action.primary': '#9C350A',
    },
    dark: {
      ...dark,
      'surface.canvas': '#090909',
      'surface.sheet': '#181818',
      'surface.raised': '#303030',
      'text.primary': '#FFFFFF',
      'text.secondary': '#D4D4D4',
      'text.tertiary': '#BCBCBC',
      'line.control': '#505050',
      'action.primary': '#FFA47D',
    },
  },
]

function luminance(hex: string) {
  const [r, g, b] = hexToChannels(hex)
    .split(', ')
    .map((c) => {
      const s = Number(c) / 255

      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    })

  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)

  return (hi + 0.05) / (lo + 0.05)
}

export function ratios(theme: Theme) {
  const surfaces = ['surface.canvas', 'surface.sheet', 'surface.sunken', 'surface.raised']
  const selected = theme['state.selected']
  const backgrounds = surfaces.map((key) => theme[key] as string)

  if (typeof selected !== 'string') {
    const canvas = hexToChannels(backgrounds[0]).split(', ').map(Number)
    const tint = hexToChannels(selected.color).split(', ').map(Number)

    backgrounds.push(
      '#' +
        canvas
          .map((c, i) =>
            Math.round(c + (tint[i] - c) * selected.alpha)
              .toString(16)
              .padStart(2, '0'),
          )
          .join(''),
    )
  }
  const pair = (a: string, b: string) => contrast(theme[a] as string, theme[b] as string)
  const minimum = (key: string) =>
    Math.min(...backgrounds.map((bg) => contrast(theme[key] as string, bg)))

  return {
    Primary: minimum('text.primary'),
    Secondary: minimum('text.secondary'),
    Tertiary: minimum('text.tertiary'),
    Link: minimum('text.link'),
    Button: pair('text.inverse', 'action.primary'),
    Badge: pair('text.onattention', 'accent.primary'),
  }
}

export function snippet(palette: Palette) {
  const block = (theme: Theme) =>
    Object.entries(theme)
      .filter(([key]) => !key.startsWith('avatar.'))
      .map(([key, value]) => `    '${key}': ${JSON.stringify(value).replaceAll('"', "'")},`)
      .join('\n')

  return `  light: {\n${block(palette.light)}\n  },\n  dark: {\n${block(palette.dark)}\n  },`
}
