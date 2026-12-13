import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { themes } from '../../../../../packages/design-tokens/src/tokens.mjs'

type Rgb = [number, number, number]

const hex = (value: unknown): Rgb => {
  const text = String(value)

  return [1, 3, 5].map((i) => Number.parseInt(text.slice(i, i + 2), 16)) as Rgb
}
const luminance = (rgb: Rgb) => {
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255

    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })

  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)

  return (hi + 0.05) / (lo + 0.05)
}

test('message backgrounds and tails use the same semantic colors', () => {
  const bubbles = readFileSync(new URL('../../styles/bot-bubble.css', import.meta.url), 'utf8')

  assert.match(
    bubbles,
    /\.cb-out,\s*\.user-message-bubble \{\s*--cb-fill: rgb\(var\(--color-bubble-user\)\)/,
  )
  assert.match(bubbles, /\.user-message-bubble \{[^}]*background-color: var\(--cb-fill\)/)
  assert.match(bubbles, /\.cb-in\.cb-bot \{\s*--cb-fill: rgb\(var\(--color-bubble-assistant\)\)/)
  assert.match(bubbles, /\.cb-tail \{[^}]*fill: var\(--cb-fill\)/)
})

test('user and assistant bubbles are distinct and keep their text and links readable', () => {
  for (const [mode, theme] of Object.entries(themes)) {
    assert.notEqual(theme['bubble.user'], theme['bubble.assistant'])
    for (const role of ['user', 'assistant']) {
      const fill = hex(theme[`bubble.${role}`])
      const text = role === 'user' ? 'text.primary' : 'text.assistant'

      for (const token of [text, 'text.link']) {
        const ratio = contrast(hex(theme[token]), fill)

        assert.ok(ratio >= 4.5, `${mode} ${role} ${token}: ${ratio.toFixed(2)}:1`)
      }
    }
  }
})
