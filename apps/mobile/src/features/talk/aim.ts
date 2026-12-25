/** The faces around the Talk button, from its middle. */
export const SEATS = [
  [-138, -96],
  [-80, -176],
  [0, -208],
  [80, -176],
  [138, -96],
] as const
export const FACE = 68
const REACH = FACE * 0.85
const CORNER = 76

/** The nearest face within reach of a finger, measured from the Talk button. */
export function aimAt(dx: number, dy: number): number | null {
  'worklet'
  let best: number | null = null
  let distance = REACH

  for (let i = 0; i < SEATS.length; i++) {
    const away = Math.hypot(dx - SEATS[i][0], dy - SEATS[i][1])

    if (away <= distance) {
      best = i
      distance = away
    }
  }

  return best
}

/** The finger is on the cross in the top right corner. `top` is where the page starts. */
export function cancels(x: number, y: number, width: number, top: number): boolean {
  'worklet'

  return x > width - CORNER && y < top + CORNER
}
