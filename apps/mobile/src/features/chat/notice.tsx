// The quiet lines between messages: a day, what is new, and what the chat itself says.
import { useRouter } from 'expo-router'
import { ChevronRight, GitBranch, Info, ShieldCheck, CircleAlert } from 'lucide-react-native'
import { View } from 'react-native'

import { useConversations } from '../../api/hooks'
import { copy } from '../../copy'
import { daysTo, day, clock } from '../../copy/time'
import { Face } from '../../kit/face'
import { Icon } from '../../kit/icon'
import { Press } from '../../kit/press'
import { T } from '../../kit/text'
import { useReview } from '../review/use-review'

import { isRunning, isInterrupted } from './bots'
import { DecisionCard } from './decision-card'

import type { Item } from './items'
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

export function EventBar({ part, preview }: { part: NoticePart; preview?: boolean }) {
  if (preview && part.code === 'delegated' && part.sessionId)
    return <TaskPreview id={part.sessionId} event={part} />

  return <EventLine part={part} />
}

function EventLine({ part, ready = false }: { part: NoticePart; ready?: boolean }) {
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
  const label =
    delegated && part.name && part.target
      ? [part.name, part.target].join(' → ')
      : [noticeText(part), part.target].filter(Boolean).join(' · ')
  const content = (
    <>
      <Icon of={icon} size={15} className={delegated ? 'text-link' : 'text-secondary'} />
      {delegated && part.name && part.target ? (
        <>
          {part.fromFace && <Face of={part.fromFace} size={22} />}
          <T numberOfLines={1} className="shrink text-[13px] font-medium">
            {part.name}
          </T>
          <T className="text-[13px] text-tertiary">→</T>
          {part.toFace && <Face of={part.toFace} size={22} />}
          <T numberOfLines={1} className="shrink text-[13px] font-medium">
            {part.target}
          </T>
        </>
      ) : (
        <T className="shrink text-[12px] font-medium text-secondary">{label}</T>
      )}
      {ready && (
        <T numberOfLines={1} className="shrink text-[12px] font-medium text-status-success">
          {copy().mobile.ready}
        </T>
      )}
      {id && <Icon of={ChevronRight} size={15} className="text-tertiary" />}
    </>
  )
  const style =
    'max-w-[94%] min-h-10 flex-row items-center gap-1.5 rounded-xl border border-line-control/70 bg-surface-canvas px-3 py-2'

  return (
    <View className="gap-3">
      <View className="mx-[19px] flex-row items-center">
        <View className="h-px flex-1 bg-line-control" />
        {id ? (
          <Press
            className={style}
            onPress={() => router.push(`/chat/${encodeURIComponent(id)}`)}
            accessibilityLabel={label}
          >
            {content}
          </Press>
        ) : (
          <View className={style}>{content}</View>
        )}
        <View className="h-px flex-1 bg-line-control" />
      </View>
    </View>
  )
}

export function TaskPreview({
  id,
  compact = false,
  event,
}: {
  id: string
  compact?: boolean
  event?: NoticePart
}) {
  const row = useConversations().data?.find((r) => r.sessionId === id)

  if (
    !row?.isOwner ||
    !row.workspace?.projectId ||
    row.archivedAt ||
    isRunning(row) ||
    isInterrupted(row)
  )
    return event ? <EventLine part={event} /> : null

  return (
    <Changes event={event} id={id} title={compact ? undefined : row.title || row.firstMessage} />
  )
}

function Changes({ id, title, event }: { id: string; title?: string; event?: NoticePart }) {
  const router = useRouter()
  const { files, status, truncated, branch } = useReview(id)

  if (status !== 'ready' || !files.length) return event ? <EventLine part={event} /> : null
  const added = files.reduce((n, f) => n + f.added, 0)
  const removed = files.reduce((n, f) => n + f.removed, 0)

  return (
    <View className="gap-2">
      {event && <EventLine part={event} ready />}
      <Press
        onPress={() => router.push(`/review/${encodeURIComponent(id)}`)}
        className="mx-[19px] my-2 flex-row items-center gap-3 rounded-2xl bg-surface-sunken p-3"
      >
        {title ? (
          <View className="h-[84px] w-[96px] justify-center gap-1.5 rounded-xl bg-surface-sheet px-2.5">
            <View className="flex-row items-center gap-1">
              <Icon of={GitBranch} size={12} className="text-link" />
              <T numberOfLines={1} className="shrink text-[10px] text-tertiary">
                {branch ?? copy().code.title}
              </T>
            </View>
            <T numberOfLines={1} className="text-[11px] font-semibold">
              {files[0]?.path.split('/').pop()}
            </T>
            {files.slice(0, 3).map((file) => (
              <View
                key={file.path}
                className="h-1.5 flex-row overflow-hidden rounded-full bg-line-control"
              >
                {!!file.added && (
                  <View className="bg-status-success" style={{ flex: file.added }} />
                )}
                {!!file.removed && (
                  <View className="bg-status-danger" style={{ flex: file.removed }} />
                )}
              </View>
            ))}
          </View>
        ) : (
          <Icon of={GitBranch} size={19} />
        )}
        <View className="flex-1 gap-1">
          {title && (
            <T numberOfLines={2} className="font-semibold">
              {title}
            </T>
          )}
          <T className="text-[13px] text-secondary">
            {truncated ? copy().mobile.truncated : copy().review.changed(files.length)}{' '}
            <T className="text-[13px] text-status-success">+{added}</T>{' '}
            <T className="text-[13px] text-status-danger">−{removed}</T>
          </T>
        </View>
        <Icon of={ChevronRight} size={17} className="text-tertiary" />
      </Press>
    </View>
  )
}

export function ChatNotice({
  item,
  home,
  now,
  last,
}: {
  item: Exclude<Item, { type: 'post' | 'work' }>
  home: boolean
  now: number
  last?: string
}) {
  switch (item.type) {
    case 'decision':
      return <DecisionCard key={item.decision.key} home={home} decision={item.decision} />
    case 'day':
      return <Line>{[dayName(item.at, now), clock(item.at)].join(', ')}</Line>
    case 'fresh':
      return <Line strong>{copy().chat.fresh}</Line>
    case 'notice':
      return <EventBar preview={home && item.key === last} part={item.part} />
  }
}
