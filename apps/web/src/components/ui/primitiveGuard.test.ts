import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

// Native form controls and shared primitives coexist in the renderer. The
// release invariant is visible keyboard focus, not a particular wrapper.
const SRC = join(import.meta.dirname, '../..')
const css = readFileSync(join(SRC, 'styles/base.css'), 'utf8')
const inputGroup = readFileSync(join(import.meta.dirname, 'input-group.tsx'), 'utf8')

test('native interactive controls have a visible keyboard focus fallback', () => {
  assert.match(css, /:where\(\s*button,[\s\S]*?\):focus-visible\s*\{[^}]*box-shadow:[^}]*--color-line-focus/)
})

test('text fields never get the blue focus ring', () => {
  assert.match(css, /:where\(input, textarea\):focus-visible\s*\{\s*outline: none;\s*\}/)
})

test('shared chrome-less inputs mark focus on their wrapper with the neutral line', () => {
  assert.match(inputGroup, /inputGroupFocusClass = '[^']*focus-within:ring-line-active/)
  assert.match(inputGroup, /className: clsx\(inputGroupFocusClass, className\)/)
})
