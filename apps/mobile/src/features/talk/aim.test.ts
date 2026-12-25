import { aimAt, cancels, SEATS } from './aim'

test('a finger on a face aims at it, and between faces at none', () => {
  SEATS.forEach(([x, y], i) => expect(aimAt(x, y)).toBe(i))
  expect(aimAt(0, 0)).toBeNull()
  expect(aimAt(0, -208 - 68 * 0.85 - 1)).toBeNull()
})

test('only the corner with the cross cancels', () => {
  expect(cancels(380, 70, 402, 62)).toBe(true)
  expect(cancels(200, 70, 402, 62)).toBe(false)
  expect(cancels(380, 300, 402, 62)).toBe(false)
})
