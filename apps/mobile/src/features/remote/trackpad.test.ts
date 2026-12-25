import { createPointer } from './trackpad'

test('the pointer moves by gain, stays on the screen, and a small move is a click', () => {
  const pointer = createPointer({ width: 100, height: 50 })

  expect(pointer.move(10, 0)).toEqual({ x: 61, y: 25 })
  expect(pointer.move(500, 500)).toEqual({ x: 99, y: 49 })
  expect(pointer.isTap(3, 4)).toBe(true)
  expect(pointer.isTap(6, 0)).toBe(false)
})
