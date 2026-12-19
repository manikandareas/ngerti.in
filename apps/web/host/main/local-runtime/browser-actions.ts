import type { Protocol } from 'devtools-protocol'
import type { BrowserPoint } from '../../../src/api/project-browser.ts'
import type { BrowserCall } from './browser-stream.ts'

type Mouse = Protocol.Input.DispatchMouseEventRequest
export type Pointer = BrowserPoint & { click?: boolean }

export async function gesture(
  call: BrowserCall,
  start: BrowserPoint,
  bounds: { width: number; height: number },
  dispatch: (event: Mouse) => Promise<void>,
  notify: (point: Pointer) => void | Promise<void>,
  check: () => void,
  glide = 0,
  verify?: () => Promise<void>,
) {
  const { width, height } = bounds
  const valid = (p?: BrowserPoint) =>
    p &&
    Number.isFinite(p.x) &&
    Number.isFinite(p.y) &&
    p.x >= 0 &&
    p.x < width &&
    p.y >= 0 &&
    p.y < height
  const target = call.point

  if (!target || !valid(target) || (call.action === 'drag' && !valid(call.to)))
    throw new Error('Choose a point inside the viewport.')
  const travel = async (from: BrowserPoint, to: BrowserPoint, pressed = false) => {
    await notify(to)
    check()
    const began = performance.now()
    // Match the encoder's cubic easing. Only drag needs intermediate input
    // events; normal hover should not activate unrelated menus along the way.
    const count = pressed ? 14 : 1
    for (let i = 1; i <= count; i++) {
      const delay = (glide * i) / count - (performance.now() - began)
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))
      check()
      const t = 1 - (1 - i / count) ** 3
      const pos = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }
      await dispatch({
        type: 'mouseMoved',
        ...pos,
        buttons: pressed ? 1 : 0,
        button: pressed ? 'left' : 'none',
      })
    }
  }

  await travel(start, target)
  check()
  await verify?.()
  check()
  const { x, y } = target

  if (call.action === 'scroll') {
    const dx = call.dx ?? 0,
      dy = call.dy ?? 0
    const steps = glide ? Math.min(10, Math.max(1, Math.ceil(Math.hypot(dx, dy) / 65))) : 1
    for (let i = 0; i < steps; i++) {
      check()
      await dispatch({ type: 'mouseWheel', x, y, deltaX: dx / steps, deltaY: dy / steps })
      if (i + 1 < steps) await new Promise((resolve) => setTimeout(resolve, 16))
    }

    return
  }
  if (!['click', 'double_click', 'drag'].includes(call.action)) return
  for (let clickCount = 1; clickCount <= (call.action === 'double_click' ? 2 : 1); clickCount++) {
    check()
    await notify({ x, y, click: true })
    if (glide) await new Promise((resolve) => setTimeout(resolve, 40))
    check()
    await dispatch({ type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount })
    let end = target

    try {
      if (call.action === 'drag' && call.to) {
        await travel(target, call.to, true)
        end = call.to
      }
    } finally {
      await dispatch({
        type: 'mouseReleased',
        x: end.x,
        y: end.y,
        button: 'left',
        buttons: 0,
        clickCount,
      })
    }
  }
}
