// A Bot chat's chrome for the chat gallery: its intro, a group's icon, the Bot's profile. Prototype only.
import { Monitor, Pencil } from 'lucide-react'

import { AgentProviderIcon } from '../../components/agent/panel/icons'
import { Avatar } from '../../components/Avatar'

import { tint } from './bubbleTint'
import { PixelAvatar } from './PixelAvatar'
import { PixelIcon } from './PixelIcon'

import type { BubbleBot } from './BotBubble'
import type { ChannelFace } from '../../api'
import type { ReactNode } from 'react'

const PIXEL_HASH = ['..#.#..', '#######', '..#.#..', '..#.#..', '#######', '..#.#..', '..#.#..']
const TINTS = ['sand', 'peach', 'rose', 'lilac', 'sky', 'mint', 'sage']

/** The same tint for the same name, so a channel keeps its color. */
function tintFor(name: string) {
  let hash = 0

  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 997

  return TINTS[hash % TINTS.length]
}

function Member({ face, size, badge }: { face: ChannelFace; size: number; badge: boolean }) {
  return face.agent ? (
    <PixelAvatar
      id={face.id}
      avatar={face.agent.avatar}
      background={face.agent.avatarBackground}
      provider={face.agent.provider ?? undefined}
      size={size}
      badge={badge}
    />
  ) : (
    <Avatar name={face.name} size={size} className="rounded-full" />
  )
}

/**
 * A chat's icon. One member: their face. Several: up to four faces on one tile with
 * stepped corners. None (a channel): a pixel `#` on a tile in the channel's own tint.
 */
export function GroupIcon({
  faces,
  title,
  size,
}: {
  faces: ChannelFace[]
  title: string
  size: number
}) {
  if (faces.length === 1) return <Member face={faces[0]} size={size} badge />
  if (faces.length === 0)
    return (
      <span
        aria-hidden
        className="cb-px-tile cb-px-channel inline-flex shrink-0 items-center justify-center"
        style={{ ...tint(tintFor(title)), width: size, height: size }}
      >
        <PixelIcon rows={PIXEL_HASH} size={Math.max(2, Math.floor((size * 0.5) / 7))} />
      </span>
    )
  const shown = faces.slice(0, 4)
  // Two to a row, with a 1px gap and the tile's 6% inset on each side.
  const face = Math.floor((size * 0.88 - 1) / 2)

  return (
    <span
      aria-hidden
      className="cb-px-tile inline-flex shrink-0 flex-wrap content-center items-center justify-center gap-px overflow-hidden"
      style={{ width: size, height: size, padding: size * 0.06 }}
    >
      {shown.map((member) => (
        <Member key={member.id} face={member} size={face} badge={false} />
      ))}
    </span>
  )
}

/** The top of an empty chat: its icon and name, centered, then what the chat is for. */
export function BubbleIntro({
  icon,
  title,
  children,
}: {
  icon: ReactNode
  title: string
  children: ReactNode
}) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 pt-8 pb-4 text-center">
      {icon}
      <div className="mt-1 text-[17px] font-semibold leading-snug text-main">{title}</div>
      <span className="cb-px-dots" aria-hidden />
      <div className="max-w-[360px] space-y-2 text-[13px] leading-relaxed text-secondary">
        {children}
      </div>
    </div>
  )
}

/**
 * The Bot first in its chat's details: its face on a pixel stage in its tint, its name,
 * presence and runtime, then what it opens as tiles: its Task, its Desktop, and Edit for its owner.
 */
export function BotProfile({
  bot,
  status,
  runtimeLabel,
  onOpenTask,
  onOpenDesktop,
  onEdit,
}: {
  bot: BubbleBot
  /** Its presence, as a pixel LED and word. */
  status?: ReactNode
  runtimeLabel?: string
  onOpenTask?: () => void
  onOpenDesktop?: () => void
  /** Only for the Bot's owner. */
  onEdit?: () => void
}) {
  return (
    <section
      aria-label={bot.name}
      className="overflow-hidden rounded-xl border border-line-control/60 text-center"
    >
      <div className="cb-px-stage relative h-20" style={tint(bot.background)}>
        <span className="absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2">
          <PixelAvatar
            id={bot.id}
            avatar={bot.avatar}
            background={bot.background}
            provider={bot.provider}
            size={72}
          />
        </span>
      </div>
      <p className="mt-11 truncate px-6 text-[15px] font-semibold text-main">{bot.name}</p>
      <div className="mt-0.5 flex items-center justify-center gap-1 text-[12px] text-tertiary">
        {status}
        {status && runtimeLabel && <span aria-hidden>·</span>}
        {runtimeLabel && <span className="truncate">{runtimeLabel}</span>}
      </div>
      <div className="mt-3 flex justify-center gap-1 border-t border-line-control/60 p-1.5">
        {onOpenTask && (
          <Tile
            label="Task"
            onClick={onOpenTask}
            icon={<AgentProviderIcon provider={bot.provider} className="size-4" />}
          />
        )}
        {onOpenDesktop && (
          <Tile label="Desktop" onClick={onOpenDesktop} icon={<Monitor className="size-4" />} />
        )}
        {onEdit && <Tile label="Edit" onClick={onEdit} icon={<Pencil className="size-4" />} />}
      </div>
    </section>
  )
}

function Tile({ label, icon, onClick }: { label: string; icon: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-w-16 flex-1 flex-col items-center gap-1 rounded-lg px-3 py-2 text-[11.5px] text-secondary hover:bg-state-hover hover:text-main"
    >
      {icon}
      {label}
    </button>
  )
}
