/**
 * Semantic design tokens: named for what they do, never for how they look.
 *
 * This file is the single source for every platform. Desktop reads it through
 * `./tailwind.mjs`; web and mobile generators can read the same object later.
 *
 * Opaque colors are hex. A translucent state is `{ color, alpha }`: it tints
 * whatever surface it sits on, so one hover works on canvas, sheet and raised.
 */

/** @typedef {string | { color: string, alpha: number }} TokenValue */
/** @typedef {Record<string, TokenValue>} Theme */

/** @type {{ light: Theme, dark: Theme }} */
export const themes = {
  light: {
    'surface.canvas': '#EDEDED',
    'surface.sheet': '#FCFCFC',
    'surface.raised': '#FFFFFF',
    'surface.sunken': '#EBEBEB',

    'state.hover': { color: '#1C1C1C', alpha: 0.06 },
    'state.selected': { color: '#1C1C1C', alpha: 0.08 },

    'text.primary': '#1C1C1C',
    'text.secondary': '#555555',
    'text.tertiary': '#5C5C5C',
    'text.inverse': '#FFFFFF',
    'text.onattention': '#FFFFFF',
    'text.link': '#0B5CB8',

    // Lines belong to controls only; areas are separated by surfaces, not dividers.
    'line.control': '#D0D0D0',
    'line.focus': '#0B62C4',
    // A text field being typed in: a quiet neutral step, since the caret already marks it.
    'line.active': '#8F8F8F',

    'action.primary': '#0B62C4',

    'status.success': '#1F784D',
    'status.warning': '#805200',
    'status.danger': '#C02B3A',
    // Something needs the person's attention: unread counts, waiting questions.
    'status.attention': '#B83A0A',

    // Data series and heatmaps: one muted blue, intensity by opacity.
    'data.1': '#0B62C4',

    // A Bot's character may sit on one of these: light tints behind colourful art.
    'avatar.sand': '#F2E7D3',
    'avatar.peach': '#F8DCCB',
    'avatar.rose': '#F6D5DE',
    'avatar.lilac': '#E5DCF5',
    'avatar.sky': '#D6E6F7',
    'avatar.mint': '#D3EEDF',
    'avatar.sage': '#E1E9D1',
    'avatar.slate': '#E1E4EA',
  },
  dark: {
    'surface.canvas': '#121212',
    'surface.sheet': '#1B1B1B',
    'surface.raised': '#282828',
    'surface.sunken': '#202020',

    'state.hover': { color: '#F5F5F5', alpha: 0.06 },
    'state.selected': { color: '#F5F5F5', alpha: 0.08 },

    'text.primary': '#F5F5F5',
    'text.secondary': '#B1B1B1',
    'text.tertiary': '#A1A1A1',
    'text.inverse': '#FFFFFF',
    'text.onattention': '#121212',
    'text.link': '#7FC0FF',

    'line.control': '#383838',
    'line.focus': '#459FFE',
    'line.active': '#626262',

    'action.primary': '#0B62C4',

    'status.success': '#38D591',
    'status.warning': '#FFB547',
    'status.danger': '#FF5667',
    'status.attention': '#F47A3F',

    'data.1': '#7FC0FF',

    // The characters are drawn for light discs, so the tints stay light in the dark.
    'avatar.sand': '#F2E7D3',
    'avatar.peach': '#F8DCCB',
    'avatar.rose': '#F6D5DE',
    'avatar.lilac': '#E5DCF5',
    'avatar.sky': '#D6E6F7',
    'avatar.mint': '#D3EEDF',
    'avatar.sage': '#E1E9D1',
    'avatar.slate': '#E1E4EA',
  },
}

/** `surface.canvas` → `--color-surface-canvas`. */
export function cssVariable(name) {
  return `--color-${name.replaceAll('.', '-')}`
}

/** `#F5F4F2` → `245, 244, 242`, the channel form Tailwind's opacity modifier needs. */
export function hexToChannels(hex) {
  const value = Number.parseInt(hex.slice(1), 16)

  return [(value >> 16) & 255, (value >> 8) & 255, value & 255].join(', ')
}

/** Whether a token carries its own alpha, so opacity modifiers don't apply to it. */
export function isTranslucent(value) {
  return typeof value === 'object'
}

/** The CSS value a token's variable holds. */
export function cssValue(value) {
  return isTranslucent(value)
    ? `rgba(${hexToChannels(value.color)}, ${value.alpha})`
    : hexToChannels(value)
}
