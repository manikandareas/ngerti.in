import { Check, CircleDashed } from 'lucide-react'

import { BotAvatarImage } from '../../components/agent/BotAvatarImage'
import { design, section } from '../options'
import { OrbitFace } from '../orbit/OrbitFace'

import type { HomeDesign } from '../options'
import type { bots } from '../sample'

export type Actions = {
  open: (id: string) => void
  answer: string
  respond: (answer: string) => void
}
export type Layout = Actions & { design: Exclude<HomeDesign, 'actual'> }

export function Face({ bot, size = 32 }: { bot: (typeof bots)[number]; size?: number }) {
  if (design === 'j' && section !== 'home') return <OrbitFace id={bot.id} size={size} />

  return <BotAvatarImage file={bot.avatar} style={{ width: size, height: size }} />
}

export const primary =
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-action-primary px-4 py-2.5 text-[13px] font-medium text-inverse hover:opacity-90 disabled:opacity-50'
export const subtle =
  'inline-flex items-center justify-center gap-2 rounded-lg px-2 py-2 text-[13px] text-secondary hover:bg-state-hover hover:text-primary'
export const secondary =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-line-control bg-surface-sheet px-3 py-2 text-[13px] font-medium text-primary hover:bg-surface-sunken'

export const row =
  'group flex w-full items-center gap-3 rounded-xl px-3 py-3.5 text-left text-sm hover:bg-state-hover'
export const muted = 'text-[13px] font-normal text-secondary'

export function TaskMark({ running }: { running: boolean }) {
  if (running) return <CircleDashed className="shrink-0 text-status-success" size={16} />

  return <Check className="shrink-0 text-tertiary" size={16} />
}
