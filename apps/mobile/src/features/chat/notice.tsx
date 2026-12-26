// The quiet lines between messages: a day, what is new, and what the chat itself says.
import { View } from 'react-native'

import { copy } from '../../copy'
import { daysTo, day } from '../../copy/time'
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
