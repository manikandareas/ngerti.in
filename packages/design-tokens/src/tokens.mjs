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
    'surface.canvas': '#FAFAFA',
    'surface.sheet': '#FFFFFF',
    'surface.raised': '#FFFFFF',
    'surface.sunken': '#F2F2F2',

    'bubble.user': '#EEEEEE',
    'bubble.assistant': '#F3F3F3',
    'text.assistant': '#181818',

    'state.hover': { color: '#191919', alpha: 0.045 },
    'state.selected': { color: '#191919', alpha: 0.08 },

    'text.primary': '#191919',
    'text.secondary': '#555555',
    'text.tertiary': '#666666',
    'text.inverse': '#FFFFFF',
    'text.onattention': '#191919',
    'text.link': '#AA3125',

    // Lines belong to controls only; areas are separated by surfaces, not dividers.
    'line.control': '#E1E1E1',
    'line.focus': '#C64635',
    // A text field being typed in: a quiet neutral step, since the caret already marks it.
    'line.active': '#8F8F8F',

    // Coral Peach is a fill. Use the stronger status tone for standalone text.
    'accent.primary': '#FF826D',
    'action.primary': '#2B2B2B',

    'status.success': '#1F784D',
    'status.warning': '#805200',
    'status.danger': '#C02B3A',
    // Something needs the person's attention: unread counts, waiting questions.
    'status.attention': '#AA3125',

    // Data series use the same accent as the activity indicators.
    'data.1': '#FF826D',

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
    'surface.canvas': '#0D0D0D',
    'surface.sheet': '#191919',
    'surface.raised': '#292929',
    'surface.sunken': '#242424',

    'bubble.user': '#484848',
    'bubble.assistant': '#2A2A2A',
    'text.assistant': '#FAFAFA',

    'state.hover': { color: '#F5F5F5', alpha: 0.06 },
    'state.selected': { color: '#F5F5F5', alpha: 0.125 },

    'text.primary': '#FAFAFA',
    'text.secondary': '#CCCCCC',
    'text.tertiary': '#AFAFAF',
    'text.inverse': '#191919',
    'text.onattention': '#191919',
    'text.link': '#FFA496',

    'line.control': '#414141',
    'line.focus': '#FF826D',
    'line.active': '#626262',

    // Coral Peach is a fill. Use the stronger status tone for standalone text.
    'accent.primary': '#FF826D',
    'action.primary': '#FFFFFF',

    'status.success': '#38D591',
    'status.warning': '#FFB547',
    'status.danger': '#FF5667',
    'status.attention': '#FFA496',

    'data.1': '#FF826D',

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
