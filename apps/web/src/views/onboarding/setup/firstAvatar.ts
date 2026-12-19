import {
  encodePixelAvatar,
  resolvePixelAvatar,
} from '../../../../../../packages/pixel-avatar/recipe'
import type { Look } from './Portrait'

export function firstAvatar(look: Look) {
  const shape = (['cat', 'bunny', 'round'] as const)[look.ears]
  const color = (['peach', 'mint', 'sky', 'lilac', 'rose'] as const)[look.color]

  return encodePixelAvatar({
    ...resolvePixelAvatar('mochi'),
    shape,
    color,
    face: 'dot',
    animation: 'idle',
    accessory: shape === 'round' ? 'sprout' : 'none',
    blush: true,
    outline: true,
  })
}
