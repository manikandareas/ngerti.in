import { useEffect, useRef } from 'react'
import type { IconConfig } from './presets.ts'
import { renderIconToCanvas } from './renderer.ts'
import type { RenderIconOptions } from './renderer.ts'

export function IconCanvas({
  config,
  displaySize,
  renderSize = displaySize * 2,
  frameOverride,
  outerShadow,
  label,
}: {
  config: IconConfig
  displaySize: number
  renderSize?: number
  frameOverride?: IconConfig['frame']
  outerShadow?: boolean
  label?: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!ref.current) return
    const opts: RenderIconOptions = { frameOverride, outerShadow }

    renderIconToCanvas(ref.current, config, renderSize, opts)
  }, [config, renderSize, frameOverride, outerShadow])

  return (
    <canvas
      ref={ref}
      className="ai-canvas-crisp"
      style={{ width: displaySize, height: displaySize }}
      role="img"
      aria-label={label ?? `${config.avatar.name} app icon`}
    />
  )
}
