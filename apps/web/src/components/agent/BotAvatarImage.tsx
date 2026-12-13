import { useEffect, useRef, useState } from 'react'

import { GRID, paint, pixelShapes, renderPixels, samplePose } from '../../lib/pixel-avatar/engine'
import { resolvePixelAvatar } from '../../../../../packages/pixel-avatar/recipe'
import { subscribeAvatarFrame } from '../../lib/pixel-avatar/clock'

import type { CSSProperties } from 'react'

export function BotAvatarImage({
  file,
  looping = false,
  idle = false,
  className = '',
  style,
}: {
  file: string
  looping?: boolean
  idle?: boolean
  className?: string
  style?: CSSProperties
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [boop, setBoop] = useState<number | null>(null)

  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')

    if (!ctx || !canvas) return
    const avatar = resolvePixelAvatar(file)
    const phase = Array.from(avatar.seed).reduce((n, ch) => n + ch.charCodeAt(0) * 97, 0) % 3600
    const started = performance.now()
    let last = ''
    let frameAt = -Infinity
    const draw = (now: number, reduced: boolean) => {
      if (!reduced && now - frameAt < 75) return
      frameAt = now
      const progress = boop === null ? -1 : (now - boop) / 650
      const pose = samplePose(
        !reduced && idle ? avatar.animation : 'still',
        looping ? (reduced ? 0 : Math.max(0, now - started)) : now,
        phase,
        !reduced && progress < 1 ? progress : -1,
        looping,
      )
      // Raster changes only when a pixel-aligned pose changes.
      const shape = pixelShapes[avatar.shape]
      const key = JSON.stringify({
        ...pose,
        sx: Math.round(pose.sx * shape.w),
        sy: Math.round(pose.sy * shape.h),
        zz: pose.zz < 0 ? -1 : Math.round(pose.zz * 12),
      })

      if (key !== last) {
        paint(ctx, renderPixels(avatar, pose))
        last = key
      }
      if (boop !== null && (reduced || progress >= 1)) setBoop(null)
    }

    draw(started, matchMedia('(prefers-reduced-motion: reduce)').matches)
    if (looping || (idle && avatar.animation !== 'still') || boop !== null)
      return subscribeAvatarFrame(canvas, draw)
  }, [file, looping, idle, boop])

  return (
    <canvas
      aria-hidden="true"
      ref={ref}
      width={GRID}
      height={GRID}
      className={`inline-block shrink-0 align-middle ${className}`}
      style={{ imageRendering: 'pixelated', ...style }}
      onPointerEnter={() => {
        if (!looping && !matchMedia('(prefers-reduced-motion: reduce)').matches)
          setBoop(performance.now())
      }}
    />
  )
}
