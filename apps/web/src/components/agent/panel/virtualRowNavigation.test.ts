import assert from 'node:assert/strict'
import test from 'node:test'

import { shiftAbove } from './virtualRowNavigation.ts'

const rows = (keys: string) => [...keys].map((key) => ({ key }))
const shift = (before: string, after: string) =>
  shiftAbove(rows(before), rows(after), 'r', () => 100, 8)

test('a row added or removed above the one being read moves it by its height and gap', () => {
  assert.equal(shift('abrc', 'axbrc'), 108)
  assert.equal(shift('abrc', 'brc'), -108)
  assert.equal(shift('abrc', 'xbrc'), 0)
})

test('rows below it, or losing it, move nothing', () => {
  assert.equal(shift('abr', 'abrcd'), 0)
  assert.equal(shift('abr', 'xab'), 0)
})
