import type { CSSProperties } from 'react'

export const AVATAR = 30

/** A Bot's avatar tint as `--cb-tint`, which the bubble styles read; `none` falls back to slate. */
export const tint = (background: string) =>
  ({
    '--cb-tint': `var(--color-avatar-${background === 'none' ? 'slate' : background})`,
  }) as CSSProperties
