import { cloneElement, isValidElement } from 'react'

import { ChatIcon } from '../channels/channelParts'

import type { Item } from './types'
import type { ComponentProps } from 'react'

/** Give the actual avatar renderer a size; scaling its wrapper leaves the face small. */
export function BotPinFace({ item, size }: { item: Item; size: number }) {
  // The channel renderer also owns the provider badge and Chief of Staff crown.
  const face = item.iconNode
  const Icon = item.icon

  if (isValidElement<ComponentProps<typeof ChatIcon>>(face) && face.type === ChatIcon)
    return cloneElement(face, { size, sidebar: false })

  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-avatar-lilac text-onattention"
      style={{ width: size, height: size }}
    >
      {face ?? (Icon && <Icon size={size * 0.55} strokeWidth={1.65} />)}
    </span>
  )
}
