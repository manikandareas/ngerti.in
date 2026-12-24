import { tokenColors, tokenVariables } from '../../packages/design-tokens/src/tailwind.mjs'

const { text, ...colors } = tokenColors()
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: { extend: { colors, textColor: text } },
  plugins: [({ addBase }) => addBase(tokenVariables({ light: 'html', dark: 'html.ink' }))],
}
