import { needsUpdate } from './config'

test.each([
  ['1.0.0', '1.0.0', 1, false],
  ['1.10.0', '1.9.0', 1, false],
  ['1.9.0', '1.10.0', 1, true],
  ['1.0', '1.0.1', 1, true],
  ['2.0.0', '1.9.9', 1, false],
  ['1.0.0', '1.0.0', 2, true],
])('app %s against %s, contract %i', (version, minimumApp, contract, expected) =>
  expect(needsUpdate({ contract, minimumApp }, version)).toBe(expected),
)
