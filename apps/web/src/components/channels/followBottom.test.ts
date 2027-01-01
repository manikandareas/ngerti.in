import assert from 'node:assert/strict'
import { test } from 'node:test'

import { stillStuck } from './followBottom.ts'

test('content growing right after a follow does not let go of the bottom', () => {
  // The view was put at the bottom (top 1000); before that scroll is handled the
  // content grew by 220px, so the view now sits 220px above the new bottom.
  assert.equal(stillStuck(true, 220, 1000, 1000, 48), true)
  assert.equal(stillStuck(true, 220, 1000, 800, 48), true)
})

test('only the reader scrolling up, away from the bottom, lets go', () => {
  assert.equal(stillStuck(true, 400, 600, 1000, 48), false)
  assert.equal(stillStuck(true, 10, 990, 1000, 48), false)
  assert.equal(stillStuck(false, 10, 990, 990, 48), false)
})

test('coming back near the bottom follows again', () => {
  assert.equal(stillStuck(false, 20, 1400, 600, 48), true)
  assert.equal(stillStuck(false, 520, 900, 600, 48), false)
})

test('a shorter transcript clamped to the bottom stays attached', () => {
  assert.equal(stillStuck(true, 0, 800, 1000, 48), true)
})

test('a disappearing typing row can clamp the view before the reply grows it again', () => {
  assert.equal(stillStuck(true, 120, 540, 582, 48, true), true)
  assert.equal(stillStuck(false, 120, 540, 582, 48, true), false)
  assert.equal(stillStuck(true, 120, 540, 582, 48, false), false)
})
