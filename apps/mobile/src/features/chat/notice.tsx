// The quiet lines between messages: a day, what is new, and what the chat itself says.
import { useRouter } from 'expo-router'
import { ChevronRight, GitBranch, Info, ShieldCheck, CircleAlert } from 'lucide-react-native'
import { View } from 'react-native'

import { copy } from '../../copy'
import { daysTo, day } from '../../copy/time'
import { Icon } from '../../kit/icon'
import { Press } from '../../kit/press'
import { T } from '../../kit/text'

import type { Part } from './transcript'

type NoticePart = Extract<Part, { type: 'notice' }>

export const Line = ({ children, strong = false }: { children: string; strong?: boolean }) => (
  <View className="items-center px-8 py-1.5">
    <T
      className={`text-center text-[13px] ${strong ? 'font-semibold text-link' : 'text-tertiary'}`}
    >
      {children}
    </T>
  </View>
)

/** "Hari ini", "Kemarin", "Senin", "12 Des" */
export function dayName(at: number, now: number): string {
  const days = daysTo(at, now)

  if (days === 0) return copy().chat.today

  return days === -1 ? copy().chats.yesterday : day(at, now)
}

export function noticeText({ code, name = '', count = 0 }: NoticePart): string {
  const words = copy().chat.notices

  switch (code) {
    case 'agents_paused':
      return words.paused(count)
    case 'agent_reply_failed':
      return words.failed(name)
    case 'delegated':
      return words.delegated(name)
    case 'runtime_moved':
    case 'runtime_fallback_stopped':
    case 'settings_changed':
    case 'conversation_forked':
    case 'message_edited':
      return words[code]
    case 'participant_invited':
    case 'participant_removed':
    case 'participant_left':
      return words[code](name)
    case 'permissionExpired':
      return words.permissionExpired
    case 'permissionDenied':
      return words.permissionDenied
    case 'decision':
      return words.decision
    case 'owner':
      return words.owner
    default:
      return words.other
  }
}

export function EventBar({ part }: { part: NoticePart }) {
  const router = useRouter()
  const delegated = part.code === 'delegated'
  const id =
    delegated || part.code === 'conversation_forked' || part.code === 'message_edited'
      ? part.sessionId
      : undefined
  const icon = delegated
    ? GitBranch
    : part.code === 'agent_reply_failed'
      ? CircleAlert
      : part.code.startsWith('permission') || part.code === 'decision'
        ? ShieldCheck
        : Info
  const label = [noticeText(part), part.target].filter(Boolean).join(' · ')
  const content = (
    <>
      <Icon of={icon} size={17} className={delegated ? 'text-link' : 'text-secondary'} />
      <T className="shrink text-[14px] font-medium text-secondary">{label}</T>
      {id && <Icon of={ChevronRight} size={15} className="text-tertiary" />}
    </>
  )
  const style =
    'mx-4 min-h-11 flex-row items-center gap-2 rounded-[16px] border border-line-control bg-surface-sunken px-3 py-2'

  return id ? (
    <Press
      className={style}
      onPress={() => router.push(`/chat/${encodeURIComponent(id)}`)}
      accessibilityLabel={label}
    >
      {content}
    </Press>
  ) : (
    <View className={style}>{content}</View>
  )
}
