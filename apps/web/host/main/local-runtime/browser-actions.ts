import { path } from 'ghost-cursor'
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
  notify: (point: Pointer) => void,
  check: () => void,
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
    const distance = Math.hypot(to.x - from.x, to.y - from.y)
    const count = Math.min(14, Math.ceil(distance / 55))
    const route =
      distance > 10 ? path(from, to, { spreadOverride: Math.min(36, distance / 8) }) : []

    for (let i = 1; i <= Math.max(1, count); i++) {
      check()
      const p = i >= count ? to : (route[Math.floor((route.length * i) / count)] ?? to)
      const pos = {
        x: Math.min(width - 1, Math.max(0, p.x)),
        y: Math.min(height - 1, Math.max(0, p.y)),
      }

      await dispatch({
        type: 'mouseMoved',
        ...pos,
        buttons: pressed ? 1 : 0,
        button: pressed ? 'left' : 'none',
      })
      notify(pos)
      if (i < count) await new Promise((resolve) => setTimeout(resolve, 16))
    }
  }

  await travel(start, target)
  check()
  const { x, y } = target

  if (call.action === 'scroll') {
    await dispatch({ type: 'mouseWheel', x, y, deltaX: call.dx ?? 0, deltaY: call.dy ?? 0 })

    return
  }
  if (!['click', 'double_click', 'drag'].includes(call.action)) return
  for (let clickCount = 1; clickCount <= (call.action === 'double_click' ? 2 : 1); clickCount++) {
    check()
    await dispatch({ type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount })
    let end = target

    try {
      notify({ x, y, click: true })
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
