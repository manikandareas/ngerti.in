import clsx from 'clsx'
import { useState } from 'react'
import { createPortal } from 'react-dom'

import { SESSION_DRAG_TYPE } from '../../app/workspace/splitLayout'
import { t } from '../../i18n'
import { PX_PIN } from '../ui/chatGlyphs'
import { PixelIcon } from '../ui/PixelIcon'

import { BOT_PIN_DRAG_TYPE } from './bot-pin-drag'
import { previewPinOrder } from './bot-pin-order'
import { BotPinFace } from './BotPinFace'
import { setRowDragImage } from './rowDragImage'
import { SidebarPinShelf } from './SidebarPinShelf'
import { useBotPinDrag } from './useBotPinDrag'
import { usePinPreview } from './usePinPreview'
import './sidebar-pages.css'

import type { Item, ItemMenuRequest } from './types'
import type { ReactNode } from 'react'

type Props = {
  order?: string[]
  onPlace?: (item: Item, before: Item | null) => void
  bots: Item[]
  pinned: (item: Item) => boolean
  toggle: (item: Item) => void
  onItemMenu: (menu: ItemMenuRequest) => void
  onSelect: (key: string) => void
  onOpenKey?: (key: string, label: string | null, newTab: boolean) => void
  teamId: string
  children: ReactNode
}

/** Pins share the existing personal, team-scoped Favorites store. */
export function SidebarBotPins({
  bots,
  pinned,
  toggle,
  onSelect,
  onOpenKey,
  onItemMenu,
  teamId,
  children,
  order = [],
  onPlace,
}: Props) {
  const pins = bots.filter(pinned).sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
  const {
    zone: pinZone,
    cellWidth,
    preview: pinPreview,
    move: movePin,
    commit: commitPin,
    reset: resetPin,
  } = usePinPreview(pins, (item, before) => {
    if (onPlace) onPlace(item, before)
    else if (!pinned(item)) toggle(item)
  })
  const { dragged, setDragged, ghost, ...pointerHandlers } = useBotPinDrag(
    bots,
    pinned,
    toggle,
    (bot, target, x, y) => {
      const dataTransfer = new DataTransfer()

      dataTransfer.effectAllowed = 'copyMove'

      dataTransfer.setData(
        SESSION_DRAG_TYPE,
        JSON.stringify({ sessionId: bot.key.replace('agent-session:', ''), teamId }),
      )
      const init = { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer }

      target.dispatchEvent(new DragEvent('dragenter', init))
      target.dispatchEvent(new DragEvent('dragover', init))
      requestAnimationFrame(() => target.dispatchEvent(new DragEvent('drop', init)))
    },
    { onMove: movePin, onPinDrop: commitPin, onEnd: resetPin },
  )
  const [over, setOver] = useState(false)
  const draggedBot = bots.find((bot) => bot.key === dragged)
  const preview = pinPreview && pinPreview.key === draggedBot?.key ? pinPreview.before : undefined
  const displayPins = previewPinOrder(pins, draggedBot, preview)
  const faceSize = Math.min(60, cellWidth - 18)
  const cellHeight = faceSize + 38

  const dropBot = (data: DataTransfer) =>
    bots.find((bot) => bot.key === data.getData(BOT_PIN_DRAG_TYPE))

  return (
    <div {...pointerHandlers} className="flex flex-1 select-none flex-col">
      {draggedBot &&
        createPortal(
          <div
            ref={ghost}
            className="pointer-events-none fixed left-0 top-0 z-[9999] flex w-[88px] flex-col items-center gap-1 rounded-xl bg-surface-raised/90 p-2 shadow-lg"
          >
            <BotPinFace item={draggedBot} size={faceSize} />
            <span className="w-full truncate text-center text-[11px] text-main">
              {draggedBot.label}
            </span>
          </div>,
          document.body,
        )}
      <SidebarPinShelf open={Boolean(pins.length || draggedBot)}>
        <div
          ref={pinZone}
          data-bot-pin-zone
          aria-label={t('Pinned Bots')}
          className={clsx(
            'relative flex flex-wrap justify-center gap-1 rounded-xl p-1 transition-colors',
            (over || draggedBot) && 'bg-state-hover',
          )}
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes(BOT_PIN_DRAG_TYPE)) return
            event.preventDefault()
            event.stopPropagation()
            event.dataTransfer.dropEffect = 'move'
            setOver(true)
            if (dragged) movePin(dragged, event.clientX, event.clientY)
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false)
          }}
          onDrop={(event) => {
            const bot = dropBot(event.dataTransfer)

            if (!bot) return
            event.preventDefault()
            event.stopPropagation()
            commitPin(bot)
            setDragged(null)
            setOver(false)
          }}
        >
          {displayPins.map((bot) => (
            <PinTile
              key={bot.key}
              bot={bot}
              cellWidth={cellWidth}
              faceSize={faceSize}
              cellHeight={cellHeight}
              dragging={bot.key === dragged}
              onItemMenu={onItemMenu}
              onSelect={onSelect}
              onOpenKey={onOpenKey}
              toggle={toggle}
              teamId={teamId}
            />
          ))}
        </div>
      </SidebarPinShelf>
      <div
        data-bot-pin-list
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes(BOT_PIN_DRAG_TYPE)) {
            event.preventDefault()
            event.dataTransfer.dropEffect = 'move'
          }
        }}
        onDrop={(event) => {
          const bot = dropBot(event.dataTransfer)

          if (!bot) return
          event.preventDefault()
          event.stopPropagation()
          if (pinned(bot)) toggle(bot)
          setDragged(null)
        }}
        className="min-h-24 flex-1"
      >
        {children}
      </div>
    </div>
  )
}

type TileProps = Pick<Props, 'onItemMenu' | 'onSelect' | 'onOpenKey' | 'teamId' | 'toggle'> & {
  bot: Item
  cellWidth: number
  faceSize: number
  cellHeight: number
  dragging: boolean
}

function PinTile({
  bot,
  cellWidth,
  faceSize,
  cellHeight,
  dragging,
  onItemMenu,
  onSelect,
  onOpenKey,
  toggle,
  teamId,
}: TileProps) {
  const unpin = bot.bot || bot.botChannelOf ? t('Unpin Bot') : t('Unpin chat')

  return (
    <div
      onContextMenu={(event) => {
        event.preventDefault()
        onItemMenu({ item: bot, x: event.clientX, y: event.clientY })
      }}
      data-pin-slot={bot.key}
      className={clsx('group/pin relative shrink-0', dragging && 'opacity-60')}
      style={{ width: cellWidth }}
    >
      <button
        data-bot-pin-key={bot.key}
        draggable
        title={bot.label}
        aria-label={bot.label}
        type="button"
        aria-current={bot.active ? 'page' : undefined}
        disabled={!bot.enabled}
        onClick={(event) => {
          const newTab = event.metaKey || event.ctrlKey

          if (bot.onActivate) bot.onActivate(newTab)
          else if (newTab && onOpenKey) onOpenKey(bot.key, null, true)
          else onSelect(bot.key)
        }}
        onKeyDown={(event) => {
          if (!(event.shiftKey && event.key === 'F10') && event.key !== 'ContextMenu') return
          event.preventDefault()
          const rect = event.currentTarget.getBoundingClientRect()

          onItemMenu({ item: bot, x: rect.left, y: rect.bottom })
        }}
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = 'copyMove'
          event.dataTransfer.setData(BOT_PIN_DRAG_TYPE, bot.key)
          const sessionId = bot.key.replace('agent-session:', '')

          event.dataTransfer.setData(SESSION_DRAG_TYPE, JSON.stringify({ sessionId, teamId }))
          setRowDragImage(
            event,
            event.currentTarget.parentElement ?? event.currentTarget,
            bot.label,
          )
        }}
        style={{ height: cellHeight }}
        className={clsx(
          'flex w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[13px] hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-focus',
          bot.active && 'bg-state-selected',
        )}
      >
        <span className="relative">
          <BotPinFace item={bot} size={faceSize} />
          <span className="absolute -right-1 top-0">{bot.trailing}</span>
        </span>
        <span className="w-full truncate px-1 text-center text-[12.5px] font-medium leading-4 text-primary">
          {bot.label}
        </span>
      </button>
      <button
        type="button"
        aria-label={unpin}
        title={unpin}
        onClick={() => toggle(bot)}
        style={{ left: (cellWidth - faceSize) / 2 - 9, top: faceSize - 9 }}
        className="absolute grid size-5 cursor-pointer place-items-center rounded-md hover:bg-surface-raised focus-visible:ring-2 focus-visible:ring-line-focus"
      >
        <PixelIcon
          rows={PX_PIN}
          size={Math.max(1.5, faceSize / 28)}
          className="rotate-[30deg] text-[#ff6b6b] [filter:drop-shadow(1px_1px_0_rgba(0,0,0,0.45))]"
        />
      </button>
      {bot.actions && (
        <span className="absolute right-1 top-1 hidden rounded-md bg-surface-raised group-hover/pin:flex group-has-[:focus-visible]/pin:flex group-has-[[aria-expanded=true]]/pin:flex [@media(hover:none)]:flex">
          {bot.actions}
        </span>
      )}
    </div>
  )
}
