import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

// Native form controls and shared primitives coexist in the renderer. The
// release invariant is visible keyboard focus, not a particular wrapper.
const SRC = join(import.meta.dirname, '../..')
const css = readFileSync(join(SRC, 'index.css'), 'utf8')
const inputGroup = readFileSync(join(import.meta.dirname, 'input-group.tsx'), 'utf8')

test('native interactive controls have a visible keyboard focus fallback', () => {
  assert.match(css, /:where\(\s*button,[\s\S]*?\):focus-visible\s*\{[^}]*box-shadow:[^}]*--color-line-focus/)
  assert.match(css, /:where\(input, textarea\):focus-visible\s*\{[^}]*box-shadow:[^}]*--color-line-focus/)
})

test('shared chrome-less inputs have a focus ring on their wrapper', () => {
  assert.match(inputGroup, /inputGroupFocusClass = '[^']*focus-within:ring-line-focus/)
  assert.match(inputGroup, /className: clsx\(inputGroupFocusClass, className\)/)
})
