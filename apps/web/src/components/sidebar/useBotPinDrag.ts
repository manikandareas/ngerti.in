import { BOT_PIN_DRAG_TYPE } from './bot-pin-drag.ts'

import type { Item } from './types'
import { useSidebarRowDrag } from './useSidebarRowDrag.ts'

export function useBotPinDrag(
  bots: Item[],
  pinned: (item: Item) => boolean,
  toggle: (item: Item) => void,
  onExternalDrop?: (item: Item, target: Element, x: number, y: number) => void,
  preview?: {
    onMove: (key: string, x: number, y: number) => void
    onPinDrop: (item: Item) => void
    onEnd: () => void
  },
) {
  return useSidebarRowDrag(bots, {
    attribute: 'data-bot-pin-key',
    nativeType: BOT_PIN_DRAG_TYPE,
    onMove: preview?.onMove,
    onEnd: preview?.onEnd,
    onDrop(bot, target, source, x, y) {
      const zone = source.querySelector('[data-bot-pin-zone]')
      const bounds = zone?.getBoundingClientRect()
      // The visible shelf is still growing: accept its final content bounds
      // so a quick release need not wait for the expansion animation.
      const inShelf = Boolean(
        bounds &&
        bounds.width > 0 &&
        x >= bounds.left &&
        x <= bounds.right &&
        y >= bounds.top &&
        y <= bounds.bottom,
      )
      const pinDrop = inShelf || Boolean(target?.closest('[data-bot-pin-zone]'))
      const listDrop = Boolean(target?.closest('[data-bot-pin-list]'))

      if (pinDrop && preview) preview.onPinDrop(bot)
      else if ((pinDrop && !pinned(bot)) || (listDrop && pinned(bot))) toggle(bot)
      else if (!pinDrop && !listDrop && target) onExternalDrop?.(bot, target, x, y)
    },
  })
}
