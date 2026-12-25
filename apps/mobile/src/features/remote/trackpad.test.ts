import { createPointer, createTrackpad, HOLD_MS } from './trackpad'

test('the pointer moves by gain, stays on the screen, and a small move is a click', () => {
  const pointer = createPointer({ width: 100, height: 50 })

  expect(pointer.move(10, 0)).toEqual({ x: 61, y: 25 })
  expect(pointer.move(500, 500)).toEqual({ x: 99, y: 49 })
  expect(pointer.isTap(3, 4)).toBe(true)
  expect(pointer.isTap(6, 0)).toBe(false)
})

describe('fingers on the pad', () => {
  const said: [number, number, number][] = []
  const hold = jest.fn()
  const pad = () =>
    createTrackpad({ width: 1000, height: 1000 }, undefined, {
      point: ({ x, y }, buttons) => said.push([x, y, buttons]),
      hold,
    })
  const one = (x: number, y = 0) => [{ x, y }]
  const two = (y: number, x = 0) => [
    { x, y },
    { x: x + 40, y },
  ]

  beforeEach(() => {
    jest.useFakeTimers()
    said.length = 0
    hold.mockClear()
  })

  test('a tap clicks where the pointer is, two fingers click right', () => {
    const { touch } = pad()

    touch(one(10))
    touch(one(13))
    touch([])
    expect(said).toEqual([
      [500, 500, 1],
      [500, 500, 0],
    ])
    said.length = 0
    touch(one(10))
    touch(two(0))
    touch(one(50))
    touch([])
    expect(said).toEqual([
      [500, 500, 4],
      [500, 500, 0],
    ])
  })

  test('a move does not click, also when the finger comes back', () => {
    const { touch } = pad()

    touch(one(0))
    touch(one(100))
    touch(one(0))
    touch([])
    expect(said).toEqual([
      [610, 500, 0],
      [500, 500, 0],
    ])
  })

  test('a finger that rests first drags until it leaves', () => {
    const { touch } = pad()

    touch(one(0))
    jest.advanceTimersByTime(HOLD_MS)
    expect(hold).toHaveBeenCalledTimes(1)
    touch(one(100))
    touch([])
    expect(said).toEqual([
      [500, 500, 1],
      [610, 500, 1],
      [610, 500, 0],
    ])
  })

  test('two fingers turn the wheel, and the one that stays moves nothing', () => {
    const { touch } = pad()

    touch(one(0))
    touch(two(100))
    touch(two(76))
    touch(one(0, 76))
    touch(one(90, 90))
    touch([])
    expect(said).toEqual([
      [500, 500, 16],
      [500, 500, 0],
      [500, 500, 16],
      [500, 500, 0],
    ])
  })

  test('a touch the system takes away lets go without a click', () => {
    const { touch, cancel } = pad()

    touch(one(0))
    cancel()
    expect(said).toEqual([])
    touch(one(0))
    jest.advanceTimersByTime(HOLD_MS)
    cancel()
    expect(said).toEqual([
      [500, 500, 1],
      [500, 500, 0],
    ])
  })
})
