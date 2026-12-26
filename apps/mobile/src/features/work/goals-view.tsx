import { useIsFocused, useRouter } from 'expo-router'
import { CircleStop, Ellipsis, MessageCircle, Pause, Play } from 'lucide-react-native'
import { useState } from 'react'
import { Alert, RefreshControl, ScrollView, View } from 'react-native'

import { useConversations } from '../../api/hooks'
import { copy } from '../../copy'
import { when } from '../../copy/time'
import { BigButton, IconButton } from '../../kit/buttons'
import { Face } from '../../kit/face'
import { haptics } from '../../kit/haptics'
import { useInsets } from '../../kit/insets'
import { usePull } from '../../kit/pull'
import { ActionRow, Heading, Row } from '../../kit/rows'
import { BottomSheet } from '../../kit/sheet'
import { snack } from '../../kit/snack'
import { Empty, Failed, LoadingRows } from '../../kit/state'
import { SwipeRow } from '../../kit/swipe-row'
import { T } from '../../kit/text'
import { useNow } from '../../kit/use-now'
import { chatWith } from '../chat/bots'
import { newTask } from '../talk/new-task'

import { pauseGoal, resumeGoal, stopGoal, useGoalRows } from './goals'

import type { GoalRow } from './goals'

const over = ({ state }: GoalRow) => state === 'done' || state === 'stopped'

async function change(
  act: (goal: GoalRow) => Promise<string | undefined>,
  goal: GoalRow,
  said: string,
) {
  const failed = await act(goal)

  haptics[failed ? 'warning' : 'success']()
  const words = copy().work
  const failure = failed === 'goal_changed' ? words.goalChanged : words.goalFailed

  snack.show({ text: failed ? failure : said })
}

const toggle = (goal: GoalRow) => {
  const words = copy().work

  return goal.state === 'paused'
    ? change(resumeGoal, goal, words.goalResumed)
    : change(pauseGoal, goal, words.goalPaused)
}

export function GoalsView() {
  const router = useRouter()
  const { clear } = useInsets()
  const now = useNow(60_000, useIsFocused())
  const { goals, status, refresh } = useGoalRows()
  const pull = usePull(refresh)
  const rows = useConversations().data ?? []
  const [held, setHeld] = useState<GoalRow | null>(null)
  const words = copy().work

  if (status === 'loading') return <LoadingRows rows={4} />
  if (status === 'failed') return <Failed onRetry={() => void refresh()} />
  const chat = (goal: GoalRow) => router.push(`/chat/${chatWith(goal.sessionId, rows)}`)
  const line = (goal: GoalRow) => (
    <GoalLine
      key={goal.id}
      goal={goal}
      now={now}
      onHold={() => setHeld(goal)}
      onOpen={() =>
        goal.decisionKey
          ? router.push({ pathname: '/deck', params: { key: goal.decisionKey } })
          : chat(goal)
      }
    />
  )
  const open = goals.filter((goal) => !over(goal))
  const done = goals.filter(over)

  return (
    <>
      <ScrollView
        refreshControl={<RefreshControl {...pull} />}
        contentContainerStyle={{ paddingTop: 16, paddingBottom: clear }}
      >
        {open.map(line)}
        {!goals.length && <Empty>{words.noGoal}</Empty>}
        <View className="px-5 pt-5">
          <BigButton tone="quiet" onPress={() => newTask.write()}>
            {words.newGoal}
          </BigButton>
        </View>
        {done.length > 0 && <Heading>{words.over}</Heading>}
        {done.map(line)}
      </ScrollView>
      <GoalSheet goal={held} onChat={chat} onClose={() => setHeld(null)} />
    </>
  )
}

function GoalLine({
  goal,
  now,
  onOpen,
  onHold,
}: {
  goal: GoalRow
  now: number
  onOpen: () => void
  onHold: () => void
}) {
  const words = copy().work
  const { title, bot, state, nextCheckAt } = goal
  const checks = nextCheckAt !== undefined && nextCheckAt > now && !over(goal) && state !== 'paused'
  const row = (
    <Row
      lead={<Face of={bot?.face ?? { avatar: goal.sessionId }} size={34} />}
      title={<T className="font-semibold">{title}</T>}
      note={
        checks
          ? `${words.goal[state]}. ${words.nextCheck(when(nextCheckAt, now))}`
          : words.goal[state]
      }
      noteClass={state === 'blocked' ? 'text-status-attention' : 'text-tertiary'}
      end={
        over(goal) ? undefined : (
          <IconButton icon={Ellipsis} label={copy().chat.more} onPress={onHold} />
        )
      }
      onPress={onOpen}
      onLongPress={over(goal) ? undefined : onHold}
    />
  )

  if (over(goal)) return row

  return (
    <SwipeRow
      action={state === 'paused' ? words.resume : words.pause}
      icon={state === 'paused' ? Play : Pause}
      onAction={() => void toggle(goal)}
    >
      {row}
    </SwipeRow>
  )
}

function GoalSheet({
  goal,
  onChat,
  onClose,
}: {
  goal: GoalRow | null
  onChat: (goal: GoalRow) => void
  onClose: () => void
}) {
  const [shown, setShown] = useState(goal)

  if (goal && goal !== shown) setShown(goal)
  if (!shown) return null
  const words = copy().work
  const paused = shown.state === 'paused'
  const stop = () =>
    Alert.alert(words.stopTitle, words.stopNote, [
      { text: copy().common.cancel, style: 'cancel' },
      {
        text: words.stop,
        style: 'destructive',
        onPress: () => {
          onClose()
          void change(stopGoal, shown, words.goalStopped)
        },
      },
    ])

  return (
    <BottomSheet open={goal !== null} title={shown.title} onClose={onClose}>
      <ActionRow
        icon={MessageCircle}
        title={words.openChat}
        onPress={() => {
          onClose()
          onChat(shown)
        }}
      />
      <ActionRow
        icon={paused ? Play : Pause}
        title={paused ? words.resume : words.pause}
        onPress={() => {
          onClose()
          void toggle(shown)
        }}
      />
      <ActionRow danger icon={CircleStop} title={words.stop} onPress={stop} />
    </BottomSheet>
  )
}
