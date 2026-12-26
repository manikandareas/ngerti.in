// One message. Pull it right to answer it, hold it for what else can be done with it.
import { CornerUpLeft } from 'lucide-react-native'
import { memo } from 'react'
import { View } from 'react-native'
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler'
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import { copy } from '../../copy'
import { clock } from '../../copy/time'
import { Face } from '../../kit/face'
import { haptics } from '../../kit/haptics'
import { Icon } from '../../kit/icon'
import { SPRING } from '../../kit/motion'
import { Press } from '../../kit/press'
import { T } from '../../kit/text'
import { useOnline } from '../../kit/use-now'

import { textOf } from './blocks'
import { Content } from './content'
import { plain } from './plain'

import type { Post } from './types'
import type { AccessibilityActionEvent } from 'react-native'

const PAST = 90
const ELASTIC = 0.55
const SPOKEN = ['text', 'tool', 'reasoning', 'approval']

export type BubbleProps = {
  post: Post
  /** Shows the message it answers. */
  quote: boolean
  /** The conversation its files belong to. */
  sessionId: string
  /** Names and faces, for a chat with more than two. */
  group: boolean
  /** Missing where nothing can be written. */
  onReply?: (post: Post) => void
  onHold: (post: Post) => void
  onSteps: (post: Post) => void
}

export const Bubble = memo(function Bubble({
  post,
  quote,
  sessionId,
  group,
  onReply,
  onHold,
  onSteps,
}: BubbleProps) {
  const x = useSharedValue(0)
  const armed = useSharedValue(false)
  const { mine, sender, parts, reply, draft, at } = post
  const words = copy().chat
  const online = useOnline()
  const failed = draft?.state === 'failed'
  const refusal = draft?.errorCode === 'runtime_required' ? words.setupFailed : words.refused
  const progress = failed ? refusal : online ? words.sending : words.waiting
  const pan = usePanGesture({
    enabled: Boolean(onReply) && !draft,
    activeOffsetX: [-1000, 14],
    failOffsetY: [-10, 10],
    onUpdate: ({ translationX }) => {
      x.set(Math.max(0, translationX * ELASTIC))
      const past = translationX > PAST

      if (past === armed.get()) return
      armed.set(past)
      if (past) scheduleOnRN(haptics.threshold)
    },
    onDeactivate: () => {
      x.set(withSpring(0, SPRING))
      if (!armed.get()) return
      armed.set(false)
      if (onReply) scheduleOnRN(onReply, post)
    },
  })
  const moved = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }))
  const hint = useAnimatedStyle(() => {
    const shown = interpolate(x.get(), [8, PAST * ELASTIC], [0, 1], Extrapolation.CLAMP)

    return { opacity: shown, transform: [{ scale: shown }] }
  })
  const act: Record<string, () => void> = {
    ...(onReply && !draft ? { reply: () => onReply(post) } : {}),
    ...(parts.some(({ type }) => type === 'tool') ? { steps: () => onSteps(post) } : {}),
    more: () => onHold(post),
  }
  const labels: Record<string, string> = {
    reply: words.reply,
    steps: words.stepsOf,
    more: words.more,
  }
  const actions = {
    accessibilityActions: Object.keys(act).map((name) => ({ name, label: labels[name] })),
    onAccessibilityAction: ({ nativeEvent }: AccessibilityActionEvent) =>
      act[nativeEvent.actionName]?.(),
  }
  // VoiceOver reads a message as one, and cannot reach what is inside. A file has to be reached,
  // so there each piece is read by itself and the time carries the actions.
  const whole = parts.every(({ type }) => SPOKEN.includes(type))
  const spoken = [
    !mine && sender?.name,
    plain(textOf(parts)),
    ...(draft?.files.map(({ fileName }) => fileName) ?? []),
    draft ? progress : at > 0 && clock(at),
  ]

  return (
    <View className={`px-[19px] ${mine ? 'items-end' : 'items-start'}`}>
      <Animated.View
        style={hint}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className="absolute left-3 top-1/2 -mt-4 size-8 items-center justify-center rounded-full bg-surface-sunken"
      >
        <Icon of={CornerUpLeft} size={17} />
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View
          style={moved}
          className={`flex-row items-start gap-2 ${mine ? 'max-w-[84%]' : 'max-w-full'}`}
        >
          {group && !mine && sender?.face && <Face of={sender.face} size={32} />}
          <Press
            still
            accessible={whole}
            accessibilityRole="none"
            accessibilityLabel={spoken.filter(Boolean).join(', ')}
            {...actions}
            onLongPress={() => {
              haptics.select()
              onHold(post)
            }}
            onPress={failed ? () => onHold(post) : undefined}
            delayLongPress={350}
            className={`shrink ${
              mine ? 'rounded-[20px] rounded-br-[5px] bg-surface-sunken px-[15px] py-[11px]' : ''
            } ${draft ? 'opacity-60' : ''}`}
          >
            {group && !mine && sender && (
              <T className="mb-1 text-[13px] font-semibold">{sender.name}</T>
            )}
            {quote && reply && (
              <View className="mb-1.5 rounded-[8px] bg-state-selected px-2.5 py-1">
                <T numberOfLines={2} className="text-[15px] text-secondary">
                  {`${reply.author}: ${reply.text}`}
                </T>
              </View>
            )}
            <Content post={post} sessionId={sessionId} onSteps={onSteps} />
            {draft ? (
              <T
                className={`mt-0.5 text-right text-[12px] ${failed ? 'text-status-danger' : 'text-secondary'}`}
              >
                {progress}
              </T>
            ) : (
              at > 0 &&
              (!whole || group || !!post.state) && (
                <T
                  {...(whole ? {} : actions)}
                  maxFontSizeMultiplier={1.4}
                  className="mt-0.5 text-right text-[12px] tabular-nums text-tertiary"
                >
                  {clock(at)}
                </T>
              )
            )}
          </Press>
        </Animated.View>
      </GestureDetector>
    </View>
  )
})
