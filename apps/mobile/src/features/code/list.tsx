// The Code tab: Tasks ordered by what a person can do about them from a phone.
import { useIsFocused, useRouter } from 'expo-router'
import { BellOff, Play, Plus } from 'lucide-react-native'
import { SectionList, View } from 'react-native'

import { useConversations } from '../../api/hooks'
import { copy } from '../../copy'
import { ago, when } from '../../copy/time'
import { TabHeader } from '../../kit/bars'
import { IconButton } from '../../kit/buttons'
import { haptics } from '../../kit/haptics'
import { useInsets } from '../../kit/insets'
import { ProviderIcon } from '../../kit/provider-icon'
import { usePull } from '../../kit/pull'
import { Heading, Row } from '../../kit/rows'
import { snack } from '../../kit/snack'
import { Empty, Failed, LoadingRows } from '../../kit/state'
import { SwipeRow } from '../../kit/swipe-row'
import { T } from '../../kit/text'
import { useNow } from '../../kit/use-now'
import { newTask } from '../talk/new-task'

import { organize, useCodeTasks } from './groups'
import { Ready } from './ready'

import type { Task, Tasks } from './groups'

const GROUPS = ['ready', 'running', 'snoozed', 'done'] as const

/** Tomorrow at 09.00, when a person starts again. */
export const morning = (now: number): number =>
  new Date(new Date(now).setHours(9, 0, 0, 0)).setDate(new Date(now).getDate() + 1)

export function CodeTasks() {
  const router = useRouter()
  const focused = useIsFocused()
  const { clear } = useInsets()
  const conversations = useConversations()
  const tasks = useCodeTasks()
  const now = useNow(60_000, focused)
  const pull = usePull(conversations.refetch)
  const words = copy().code

  if (!tasks)
    return (
      <View className="flex-1 bg-surface-canvas">
        <TabHeader title={words.title} />
        {conversations.isError ? (
          <Failed onRetry={() => void conversations.refetch()} />
        ) : (
          <LoadingRows rows={4} />
        )}
      </View>
    )
  // The newest finished work is the reason to open this tab, so it shows its code.
  const [first, ...ready] = tasks.ready
  const lists: Tasks = { ...tasks, ready }
  const open = ({ id, state }: Task) => {
    const talks = state === 'working' || state === 'asks' || state === 'failed'

    router.push(talks ? `/chat/${id}` : `/review/${id}`)
  }

  return (
    <View className="flex-1 bg-surface-canvas">
      <TabHeader title={words.title}>
        <IconButton icon={Plus} label={copy().talk.title} onPress={() => newTask.write()} />
      </TabHeader>
      <SectionList
        sections={GROUPS.map((group) => ({ group, data: lists[group] })).filter(
          ({ data }) => data.length,
        )}
        keyExtractor={({ id }) => id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ paddingBottom: clear }}
        {...pull}
        ListHeaderComponent={
          first && <Ready task={first} onPress={() => router.push(`/review/${first.id}`)} />
        }
        ListEmptyComponent={first ? undefined : <Empty>{words.empty}</Empty>}
        renderSectionHeader={({ section }) => <Heading>{words[section.group]}</Heading>}
        renderItem={({ item, section }) => (
          <TaskRow
            task={item}
            snoozed={section.group === 'snoozed'}
            settled={section.group === 'done'}
            now={now}
            onOpen={() => open(item)}
          />
        )}
      />
    </View>
  )
}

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

function TaskRow({
  task,
  snoozed,
  settled,
  now,
  onOpen,
}: {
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
    <Row
      lead={
        <View className="size-11 items-center justify-center rounded-[14px] bg-surface-sunken">
          <ProviderIcon of={conversation.agentRuntime} />
        </View>
      }
      title={title}
      note={note}
      noteClass={state === 'asks' ? 'text-status-attention' : 'text-tertiary'}
      label={[title, note, project, bot?.name, time].filter(Boolean).join(', ')}
      end={
        <View className="max-w-[120px] items-end gap-1 self-start pt-1">
          <T maxFontSizeMultiplier={1.4} className="text-[12px] tabular-nums text-tertiary">
            {time}
          </T>
          {project && (
            <T
              numberOfLines={1}
              maxFontSizeMultiplier={1.4}
              className="font-mono text-[12px] text-tertiary"
            >
              {project}
            </T>
          )}
        </View>
      }
      onPress={onOpen}
    />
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
