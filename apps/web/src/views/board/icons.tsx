import clsx from 'clsx'
import { CheckCircle2, Circle, CircleDashed, Clock, Eye, XCircle } from 'lucide-react'

import { AgentAvatar } from '../../components/agent/AgentAvatar'

import { getInitials } from './types'

import type { BoardBotOption, ColumnCategory, TicketPriority } from './types'

const AVATAR_TONES = [
  'bg-avatar-sky',
  'bg-avatar-lilac',
  'bg-avatar-mint',
  'bg-avatar-sand',
  'bg-avatar-peach',
  'bg-avatar-rose',
  'bg-avatar-sage',
  'bg-avatar-slate',
] as const

function toneForSeed(seed: string): string {
  let hash = 0

  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0
  }

  return AVATAR_TONES[hash % AVATAR_TONES.length]
}

export function PriorityBars({ priority }: { priority: TicketPriority }) {
  if (priority === 'none') {
    return (
      <span
        className="inline-flex h-3.5 w-3.5 shrink-0 items-end justify-center gap-[1.5px] opacity-35"
        title="No priority"
      >
        <span className="h-[3px] w-[2px] rounded-full bg-current" />
        <span className="h-[3px] w-[2px] rounded-full bg-current" />
        <span className="h-[3px] w-[2px] rounded-full bg-current" />
      </span>
    )
  }
  const activeCount =
    priority === 'urgent' || priority === 'high' ? 3 : priority === 'medium' ? 2 : 1
  const toneClass =
    priority === 'urgent'
      ? 'bg-status-danger'
      : priority === 'high'
        ? 'bg-status-attention'
        : priority === 'medium'
          ? 'bg-status-warning'
          : 'bg-action-primary'

  return (
    <span
      className="inline-flex h-3.5 w-3.5 shrink-0 items-end justify-center gap-[1.5px]"
      title={`Priority: ${priority}`}
    >
      {[5, 8, 11].map((h, i) => (
        <span
          key={h}
          style={{ height: `${h}px` }}
          className={clsx(
            'w-[2.5px] rounded-[1px]',
            i < activeCount ? toneClass : 'bg-line-control',
          )}
        />
      ))}
    </span>
  )
}

export function CategoryIcon({
  category,
  className = 'h-3.5 w-3.5',
}: {
  category: ColumnCategory
  className?: string
}) {
  switch (category) {
    case 'backlog':
      return <CircleDashed className={clsx(className, 'text-tertiary')} />
    case 'unstarted':
      return <Circle className={clsx(className, 'text-secondary')} />
    case 'started':
      return <Clock className={clsx(className, 'text-status-warning')} />
    case 'review':
      return <Eye className={clsx(className, 'text-link')} />
    case 'done':
      return <CheckCircle2 className={clsx(className, 'text-status-success')} />
    case 'canceled':
      return <XCircle className={clsx(className, 'text-tertiary')} />
  }
}

export function AvatarCircle({
  name,
  seed,
  size = 'sm',
  title,
}: {
  name: string
  seed?: string
  size?: 'xs' | 'sm' | 'md'
  title?: string
}) {
  const dims =
    size === 'xs'
      ? 'h-4 w-4 text-[9px]'
      : size === 'md'
        ? 'h-6 w-6 text-[10.5px]'
        : 'h-5 w-5 text-[10px]'

  return (
    <span
      title={title ?? name}
      className={clsx(
        'inline-flex shrink-0 items-center justify-center rounded-full font-semibold tracking-tight text-[#1C1C1C] ring-1 ring-black/10',
        dims,
        toneForSeed(seed ?? name),
      )}
    >
      {getInitials(name)}
    </span>
  )
}

const FACE_PX = { xs: 16, sm: 20, md: 24 } as const

/** A Bot's own face when the board knows it; its initials otherwise. */
export function BotFace({
  id,
  name,
  bots,
  bot: resolvedBot,
  size = 'sm',
}: {
  id: string | null
  name: string
  bots?: BoardBotOption[]
  bot?: BoardBotOption | null
  size?: 'xs' | 'sm' | 'md'
}) {
  const bot = resolvedBot ?? (id && bots ? bots.find((b) => b.id === id) : undefined)

  if (!bot?.avatar) return <AvatarCircle name={name} seed={id ?? name} size={size} />

  return (
    <span title={name} className="inline-flex shrink-0">
      <AgentAvatar
        agentId={bot.id}
        avatar={bot.avatar}
        avatarBackground={bot.avatar_background ?? undefined}
        provider={bot.provider}
        size={FACE_PX[size]}
        showBadge={false}
      />
    </span>
  )
}
