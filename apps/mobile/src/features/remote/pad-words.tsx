import { useEffect } from 'react'
import { AccessibilityInfo, View } from 'react-native'

import { copy } from '../../copy'
import { Face } from '../../kit/face'
import { T } from '../../kit/text'
import { activityOf } from '../chat/activity'
import { faceOf, isRunning } from '../chat/bots'

import type { RemoteState } from './socket'
import type { AgentConversation } from '../../../../web/src/api/agent-types'

/** What keeps this phone from holding the screen, in words. */
function problemOf(state: RemoteState): string | undefined {
  const words = copy().remote

  if (state.state === 'closed') return words.ended[state.reason]
  if (state.state === 'busy') return words.busy

  return state.state === 'unsupported' ? words.unsupported : undefined
}

/** On the pad: how to use it, or who uses the screen until you do. */
export function PadWords({
  state,
  bot,
  row,
  over,
}: {
  state: RemoteState
  bot?: AgentConversation
  row?: AgentConversation
  /** The pad lies over the picture, so only what cannot wait is said. */
  over: boolean
}) {
  const words = copy().remote
  const problem = problemOf(state)

  useEffect(() => {
    if (problem) AccessibilityInfo.announceForAccessibility(problem)
  }, [problem])

  if (problem)
    return (
      <T
        className={`max-w-[290px] text-center leading-snug ${over ? 'rounded-[16px] bg-black/70 text-white px-5 py-3' : ''}`}
      >
        {problem}
      </T>
    )
  if (over) return null
  if (state.state === 'human')
    return (
      <View className="max-w-[260px] gap-2" pointerEvents="none">
        <T className="text-center text-[15px] leading-relaxed text-secondary">{words.hint}</T>
        <T className="text-center text-[13px] leading-relaxed text-tertiary">{words.more}</T>
      </View>
    )
  if (!bot || !row) return null
  const running = isRunning(row)
  const doing = activityOf(row)

  return (
    <View className="flex-row items-center gap-2">
      <Face of={faceOf(bot)} size={28} state={running ? 'working' : 'idle'} />
      <T className="max-w-[260px] text-center text-[14px] leading-snug text-secondary">
        {running
          ? words.doing(bot.title, doing === copy().activity.other ? undefined : doing)
          : words.resting(bot.title)}
      </T>
    </View>
  )
}

export function noteOf(state: RemoteState, bot?: string): string {
  const words = copy().remote

  switch (state.state) {
    case 'opening':
      return words.opening
    case 'asking':
      return words.asking
    case 'human':
      return words.mine
    case 'closed':
      return state.reason === 'unavailable' ? words.asleep : words.cut
    default:
      return bot ? words.holds(bot) : words.watching
  }
}

export function actionOf({ state }: RemoteState, bot?: string): string {
  const words = copy().remote

  if (state === 'closed') return words.again
  if (state === 'human') return words.give(bot)

  return state === 'asking' ? words.asking : words.take
}
