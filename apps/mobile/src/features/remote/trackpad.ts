const GAIN = 1.1
const TAP = 6

/** How long a finger rests before what follows is a drag. */
export const HOLD_MS = 380
/** Two fingers move this far for one step of the wheel. */
const WHEEL = 12

export const LEFT = 1
export const RIGHT = 4
const WHEEL_UP = 8
const WHEEL_DOWN = 16
const WHEEL_LEFT = 32
const WHEEL_RIGHT = 64

export type Point = { x: number; y: number }
type Size = { width: number; height: number }

const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), max - 1)

export function createPointer(size: Size, at: Point = { x: size.width / 2, y: size.height / 2 }) {
  let { x, y } = at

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

/** Reads fingers as a mouse: move, click, right click, wheel, and a drag after a hold. */
export function createTrackpad(
  size: Size,
  start: Point | undefined,
  on: {
    /** The pointer is here, with these RFB buttons down. */
    point: (at: Point, buttons: number) => void
    /** The finger rested long enough: it drags from now on. */
    hold: () => void
  },
) {
  const pointer = createPointer(size, start)
  let at = pointer.move(0, 0)
  let last: Point & { fingers: number } = { x: 0, y: 0, fingers: 0 }
  let most = 0
  let travel = { x: 0, y: 0 }
  let moved = false
  let dragging = false
  let wheel = { x: 0, y: 0 }
  let timer: ReturnType<typeof setTimeout> | undefined

  function click(button: number) {
    on.point(at, button)
    on.point(at, 0)
  }

  function scroll(dx: number, dy: number) {
    wheel = { x: wheel.x + dx, y: wheel.y + dy }
    // The page follows the fingers, as everywhere on a phone.
    for (; wheel.y <= -WHEEL; wheel.y += WHEEL) click(WHEEL_DOWN)
    for (; wheel.y >= WHEEL; wheel.y -= WHEEL) click(WHEEL_UP)
    for (; wheel.x <= -WHEEL; wheel.x += WHEEL) click(WHEEL_RIGHT)
    for (; wheel.x >= WHEEL; wheel.x -= WHEEL) click(WHEEL_LEFT)
  }

  function finish(clicks: boolean) {
    clearTimeout(timer)
    if (dragging) on.point(at, 0)
    else if (clicks && most && !moved) click(most > 1 ? RIGHT : LEFT)
    dragging = moved = false
    most = 0
    last = { x: 0, y: 0, fingers: 0 }
  }

  return {
    /** Where the pointer is. */
    at: () => at,
    /** Every finger on the pad now, each time one lands, moves or leaves. */
    touch: (touches: readonly Point[]): void => {
      const fingers = touches.length

      if (!fingers) return finish(true)
      const x = touches.reduce((sum, touch) => sum + touch.x, 0) / fingers
      const y = touches.reduce((sum, touch) => sum + touch.y, 0) / fingers
      const [dx, dy] = [x - last.x, y - last.y]
      const same = fingers === last.fingers

      last = { x, y, fingers }
      if (!same) {
        // The middle of the fingers jumps when one comes or goes; the pointer must not.
        clearTimeout(timer)
        if (!most) {
          travel = { x: 0, y: 0 }
          wheel = { x: 0, y: 0 }
          timer = setTimeout(() => {
            dragging = true
            on.point(at, LEFT)
            on.hold()
          }, HOLD_MS)
        }
        most = Math.max(most, fingers)

        return
      }
      travel = { x: travel.x + dx, y: travel.y + dy }
      if (!moved && pointer.isTap(travel.x, travel.y)) return
      moved = true
      if (!dragging) clearTimeout(timer)
      if (fingers === 2 && !dragging) scroll(dx, dy)
      // The finger that stays after a scroll does not move the pointer.
      else if (most === 1 || dragging) {
        at = pointer.move(dx, dy)
        on.point(at, dragging ? LEFT : 0)
      }
    },
    /** The system took the touch away: let go, without a click. */
    cancel: () => finish(false),
  }
}
