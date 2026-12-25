const GAIN = 1.1
const TAP = 6
const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), max - 1)

export function createPointer(size: { width: number; height: number }) {
  let x = size.width / 2
  let y = size.height / 2

  return {
    /** `dx` and `dy` are the finger's movement since the last call. */
    move(dx: number, dy: number) {
      x = clamp(x + dx * GAIN, size.width)
      y = clamp(y + dy * GAIN, size.height)

      return { x: Math.round(x), y: Math.round(y) }
    },
    /** `dx` and `dy` are the finger's whole movement. */
    isTap: (dx: number, dy: number) => Math.hypot(dx, dy) < TAP,
  }
}
