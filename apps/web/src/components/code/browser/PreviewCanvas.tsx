import { useRef, useState } from 'react'
import { t } from '../../../i18n'
import { screenshot } from './previewArtifacts'
import type { useProjectBrowser } from './useProjectBrowser'
import type { BrowserPoint, BrowserRegion } from '../../../api/project-browser'
import type { MouseEvent } from 'react'

type Tool = 'pointer' | 'pick' | 'region'
type Browser = ReturnType<typeof useProjectBrowser>
const area = (a: BrowserPoint, b: BrowserPoint) => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  width: Math.abs(a.x - b.x),
  height: Math.abs(a.y - b.y),
})

export function PreviewCanvas({
  browser,
  tool,
  reset,
  scope,
  zoom,
  overlay,
}: {
  overlay?: React.ReactNode
  browser: Pick<Browser, 'send' | 'canvas' | 'frame' | 'agent'>
  tool: Tool
  reset: () => void
  scope: string
  zoom: number
}) {
  const { send, canvas, agent } = browser
  const frame = browser.frame ?? { width: 1, height: 1, sensitive: true, url: '' }
  const [outline, setOutline] = useState<BrowserRegion>()
  const start = useRef<BrowserPoint | undefined>(undefined)
  const last = useRef(0)
  const point = (event: MouseEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const position = (at: number, dimension: number, scale: number) =>
      Math.max(0, Math.min(dimension - 1, Math.round((at / scale) * dimension)))

    return {
      x: position(event.clientX - rect.left, frame.width, rect.width),
      y: position(event.clientY - rect.top, frame.height, rect.height),
    }
  }
  const finish = () => {
    start.current = undefined
    setOutline(undefined)
    reset()
  }
  const disabled = agent || !frame.url || frame.sensitive

  return (
    <div
      className="relative mx-auto shrink-0 bg-white shadow-sm"
      style={{
        width: zoom ? frame.width * zoom : '100%',
        maxWidth: zoom ? undefined : frame.width,
        aspectRatio: String(frame.width) + '/' + String(frame.height),
      }}
    >
      <canvas
        ref={canvas}
        className="block size-full touch-none outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-current"
        style={{ cursor: agent ? 'default' : tool === 'pointer' ? 'auto' : 'crosshair' }}
        role="application"
        tabIndex={disabled ? -1 : 0}
        aria-label={t('Interactive browser preview')}
        onPointerDown={(event) => {
          if (disabled || event.button !== 0) return
          event.currentTarget.focus({ preventScroll: true })
          const pos = point(event)

          if (tool === 'region') {
            start.current = pos
            event.currentTarget.setPointerCapture(event.pointerId)
            setOutline(area(pos, pos))
          }
        }}
        onPointerMove={(event) => {
          if (disabled) return
          if (start.current) {
            setOutline(area(start.current, point(event)))

            return
          }
          if (tool !== 'pointer' || Date.now() - last.current < 65) return
          last.current = Date.now()
          send({ type: 'hover', ...point(event) })
        }}
        onPointerCancel={finish}
        onPointerUp={(event) => {
          if (disabled || event.button !== 0) return
          const pos = point(event)

          if (tool === 'region' && start.current)
            screenshot(scope, event.currentTarget, frame.url, area(start.current, pos))
          else if (tool === 'pick') send({ type: 'pick', ...pos })
          else if (tool === 'pointer') send({ type: 'click', ...pos })
          finish()
        }}
        onWheel={(event) => {
          if (disabled || event.ctrlKey || event.metaKey) return
          const delta = (value: number) => Math.max(-8000, Math.min(8000, value))

          send({
            type: 'scroll',
            ...point(event),
            dx: delta(event.deltaX),
            dy: delta(event.deltaY),
          })
        }}
        onPaste={(event) => {
          if (disabled) return
          const text = event.clipboardData.getData('text/plain')

          if (text && text.length <= 4096) {
            event.preventDefault()
            send({ type: 'text', text })
          }
        }}
        onKeyDown={(event) => {
          if (disabled || event.nativeEvent.isComposing || event.key === 'F6') return
          if (event.key === 'Escape' && tool !== 'pointer') {
            event.preventDefault()
            event.stopPropagation()
            finish()

            return
          }
          if (
            (event.ctrlKey || event.metaKey) &&
            !['a', 'z', 'y'].includes(event.key.toLowerCase())
          )
            return
          if (
            ['Alt', 'Shift', 'Control', 'Meta', 'CapsLock', 'Dead', 'Process'].includes(event.key)
          )
            return
          event.preventDefault()
          event.stopPropagation()
          if (event.key.length === 1 && !event.ctrlKey && !event.metaKey)
            send({ type: 'text', text: event.key })
          else
            send({
              type: 'key',
              key: event.key,
              shift: event.shiftKey,
              meta: event.metaKey,
              alt: event.altKey,
              control: event.ctrlKey,
            })
        }}
      />
      {overlay}
      {outline && (
        <span
          className="pointer-events-none absolute border-2 border-current bg-state-selected/30"
          style={{
            top: String((outline.y / frame.height) * 100) + '%',
            left: String((outline.x / frame.width) * 100) + '%',
            width: String((outline.width / frame.width) * 100) + '%',
            height: String((outline.height / frame.height) * 100) + '%',
          }}
        />
      )}
    </div>
  )
}
