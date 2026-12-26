import { BellOff, Play } from 'lucide-react-native'
import { View } from 'react-native'

import { copy } from '../../copy'
import { ago, when } from '../../copy/time'
import { haptics } from '../../kit/haptics'
import { Press } from '../../kit/press'
import { ProviderIcon } from '../../kit/provider-icon'
import { snack } from '../../kit/snack'
import { SwipeRow } from '../../kit/swipe-row'
import { T } from '../../kit/text'

import { organize } from './groups'

import type { Task } from './groups'

/** Tomorrow at 09.00, when a person starts again. */
const morning = (now: number): number =>
  new Date(new Date(now).setHours(9, 0, 0, 0)).setDate(new Date(now).getDate() + 1)

function change(task: Task, until: number | null, said: string, undo?: () => void) {
  const { lastActiveAt } = task.conversation

  organize(task.id, { snoozedUntil: until, lastActiveAt }).then(
    () => {
      haptics.success()
      snack.show({ text: said, undo })
    },
    () => {
      haptics.warning()
      snack.show({ text: copy().code.failed })
    },
  )
}

export function TaskRow({
  device,
  task,
  snoozed,
  settled,
  now,
  onOpen,
}: {
  device?: string
  task: Task
  snoozed: boolean
  settled: boolean
  now: number
  onOpen: () => void
}) {
  const words = copy().code
  const { title, project, bot, state, at, conversation } = task
  const until = Date.parse(conversation.projectOrganization?.snoozedUntil ?? '')
  const note = snoozed
    ? words.snoozedUntil(when(until, now))
    : settled
      ? words.done
      : words.states[state]
  const time = ago(at, now)
  const row = (
    <Press
      onPress={onOpen}
      still
      accessibilityLabel={[title, note, project, device, bot?.name, time]
        .filter(Boolean)
        .join(', ')}
      className="mx-4 gap-1.5 border-b border-line-control/60 py-3.5"
    >
      <View className="flex-row items-center gap-2">
        <T numberOfLines={1} className="min-w-0 flex-1 text-[16px] font-medium">
          {title}
        </T>
        <T
          numberOfLines={1}
          className={`max-w-[43%] text-[13px] font-medium ${snoozed || settled ? 'text-tertiary' : state === 'asks' || state === 'failed' ? 'text-status-warning' : state === 'ready' ? 'text-status-success' : 'text-secondary'}`}
        >
          {note}
        </T>
      </View>
      <View className="flex-row items-center gap-2">
        {conversation.agentRuntime && <ProviderIcon of={conversation.agentRuntime} size={16} />}
        <T numberOfLines={1} className="min-w-0 flex-1 text-[14px] text-tertiary">
          {[project, device ?? bot?.name].filter(Boolean).join(' · ')}
        </T>
        <T className="text-[13px] tabular-nums text-tertiary">{time}</T>
      </View>
    </Press>
  )

  // Someone else's order of work, or one that is over, is not this row's to change.
  if (settled) return row

  return (
    <SwipeRow
      action={snoozed ? words.wake : words.snooze}
      icon={snoozed ? Play : BellOff}
      onAction={() => {
        if (snoozed) {
          change(task, null, words.woken)

          return
        }
        const later = morning(Date.now())

        change(task, later, words.snoozedUntil(when(later, Date.now())), () =>
          change(task, null, words.woken),
        )
      }}
    >
      {row}
    </SwipeRow>
  )
}
