// The Deck around its cards: the page, the head of a card, and the end of the pile.
import { X } from 'lucide-react-native'
import { View } from 'react-native'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'

import { copy } from '../../copy'
import { BigButton, IconButton } from '../../kit/buttons'
import { Face, Sprite } from '../../kit/face'
import { useInsets } from '../../kit/insets'
import { Markdown } from '../../kit/markdown'
import { T } from '../../kit/text'
import { faceFrom } from '../chat/bots'

import { Countdown } from './body'
import { titleOf } from './title'

import type { Way } from './card'
import type { Decision } from './decisions'
import type { Failure } from './use-decisions'
import type { ReactNode } from 'react'

export function Page({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  const { top } = useInsets()

  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={{ paddingTop: top }}
      className="flex-1 bg-surface-canvas px-4"
    >
      <View className="flex-row items-center justify-between">
        <T accessibilityRole="header" className="shrink pl-2 text-[22px] font-semibold">
          {title}
        </T>
        <IconButton icon={X} label={copy().common.close} onPress={onClose} />
      </View>
      {children}
    </KeyboardAvoidingView>
  )
}

const ACTIONS: Way[] = ['approve', 'deny', 'snooze']

export function Head({
  item,
  failure,
  moving,
  onWay,
  children,
}: {
  item: Decision
  failure?: Failure
  moving: boolean
  /** Missing for the cards behind the first. */
  onWay?: (way: Way) => void
  children: ReactNode
}) {
  const words = copy().deck
  const { bot, detail, expiresAt, swipe, source } = item
  const over = failure === 'expired' || failure === 'elsewhere'
  const names: Record<Way, string> = {
    approve: source === 'plan' ? words.stamp.plan : words.stamp.approve,
    deny: source === 'question' || source === 'secret' ? words.skip : words.deny,
    snooze: words.snooze,
  }

  return (
    <>
      <View className="flex-row items-center gap-3">
        <Face
          of={faceFrom(item.sessionId, bot.avatar, bot.background)}
          size={56}
          state={moving ? 'idle' : 'still'}
        />
        <T numberOfLines={1} className="min-w-0 flex-1 font-semibold">
          {bot.name}
        </T>
        {expiresAt && !over && <Countdown until={expiresAt} />}
      </View>
      <T
        accessibilityRole="header"
        accessibilityActions={
          onWay && !over
            ? ACTIONS.filter((way) => swipe[way]).map((way) => ({ name: way, label: names[way] }))
            : undefined
        }
        onAccessibilityAction={({ nativeEvent }) => onWay?.(nativeEvent.actionName as Way)}
        className={`mt-6 text-[27px] font-semibold leading-[1.18] tracking-[-0.4px] ${over ? 'text-secondary' : ''}`}
      >
        {over
          ? failure === 'expired'
            ? words.failed.expired(bot.name)
            : words.failed.elsewhere
          : titleOf(item)}
      </T>
      {failure === 'offline' && (
        <T accessibilityLiveRegion="polite" className="mt-2.5 text-status-danger">
          {words.failed.offline}
        </T>
      )}
      {!over && detail && (
        <View className="mt-2.5">
          <Markdown quiet>{detail}</Markdown>
        </View>
      )}
      {!over && children}
    </>
  )
}

export function Done({ onClose, missing }: { onClose: () => void; missing?: boolean }) {
  const words = copy().deck

  return (
    <View className="flex-1 items-center justify-center gap-5">
      <Sprite avatar="mochi" size={128} state="idle" />
      {!missing && (
        <T className="max-w-[260px] text-center leading-relaxed text-secondary">{words.doneNote}</T>
      )}
      <BigButton onPress={onClose} className="px-7">
        {words.back}
      </BigButton>
    </View>
  )
}
