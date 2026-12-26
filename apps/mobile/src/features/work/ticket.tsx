// A card on the Board: lying in its column, in hand, and opened.
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { View } from 'react-native'
import Animated, {
  FadeIn,
  FadeOutDown,
  SlideInDown,
  useReducedMotion,
} from 'react-native-reanimated'

import { useConversations } from '../../api/hooks'
import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { Choice } from '../../kit/choice'
import { Face } from '../../kit/face'
import { haptics } from '../../kit/haptics'
import { useInsets } from '../../kit/insets'
import { FADE_MS } from '../../kit/motion'
import { Press } from '../../kit/press'
import { BottomSheet } from '../../kit/sheet'
import { snack } from '../../kit/snack'
import { T } from '../../kit/text'
import { chatWith } from '../chat/bots'

import { moveCard, useCardChat } from './board'

import type { Card, Column } from './board'

const HOLD_MS = 380

/** Puts a card in another column and says what came of it. `back` is where an undo takes it. */
export async function put(card: Card, to: Column, back?: Column) {
  const words = copy().work
  const moved = await moveCard(card, to.id)

  if (moved.failure) {
    haptics.warning()
    snack.show({ text: words.moveFailed[moved.failure] })

    return
  }
  haptics.success()
  const rested = card.state === 'idle' || card.state === 'done'
  const began = rested && moved.run !== null

  if (began && moved.run !== 'waiting_deps' && card.bot) {
    snack.show({ text: words.begins(card.bot.name) })

    return
  }
  // Moving back does not stop a Bot, and into a column that starts one it would even start it.
  const undoes = !began && !(rested && back?.autoStart && card.bot)

  snack.show({
    text: words.moved(to.name),
    undo:
      back && undoes
        ? () => void put({ ...card, column: to.id, revision: moved.revision }, back)
        : undefined,
  })
}

const stateOf = ({ state }: Card) => copy().work.card[state]

export function Ticket({
  card,
  onOpen,
  onHold,
}: {
  card: Card
  onOpen: () => void
  onHold?: () => void
}) {
  const { key, title, bot, state } = card
  const said = stateOf(card)

  return (
    <Press
      delayLongPress={HOLD_MS}
      accessibilityLabel={[key, title, bot?.name, said].filter(Boolean).join(', ')}
      accessibilityHint={onHold ? copy().work.holdCard : undefined}
      onPress={onOpen}
      onLongPress={onHold}
      className="rounded-[20px] bg-surface-raised p-4 shadow-[0_1px_3px_rgba(0,0,0,0.09)]"
    >
      <T className="font-mono text-[13px] text-tertiary">{key}</T>
      <T className="mt-1 text-[19px] font-medium leading-snug">{title}</T>
      {(bot !== undefined || said !== '') && (
        <View className="mt-4 flex-row items-center gap-2.5">
          {bot?.face && <Face of={bot.face} size={34} />}
          <T numberOfLines={1} className="flex-1 text-[15px] text-secondary">
            {bot?.name}
          </T>
          <T
            className={`text-[15px] ${
              state === 'blocked' || state === 'unknown'
                ? 'font-medium text-status-attention'
                : 'text-secondary'
            }`}
          >
            {said}
          </T>
        </View>
      )}
    </Press>
  )
}

/** The card in hand, while the columns still turn above it. */
export function Hand({
  card,
  to,
  onPut,
  onCancel,
}: {
  card: Card
  to: Column
  onPut: () => void
  onCancel: () => void
}) {
  const { tabs } = useInsets()
  const reduced = useReducedMotion()
  const words = copy().work

  return (
    <Animated.View
      entering={
        reduced
          ? FadeIn.duration(FADE_MS)
          : SlideInDown.springify().stiffness(420).damping(40).withInitialValues({ originY: 160 })
      }
      exiting={reduced ? undefined : FadeOutDown.duration(160)}
      style={{ bottom: tabs + 10 }}
      className="absolute inset-x-3 rounded-[24px] bg-action-primary p-4 shadow-[0_8px_28px_rgba(0,0,0,0.28)]"
    >
      <T numberOfLines={2} className="font-semibold text-inverse">
        {card.title}
      </T>
      <T className="mb-3 mt-0.5 text-[15px] text-inverse opacity-75">{words.carry}</T>
      <View className="flex-row gap-2">
        <Press onPress={onCancel} className="min-h-12 justify-center rounded-[14px] px-4">
          <T className="font-medium text-inverse">{copy().common.cancel}</T>
        </Press>
        <Press
          onPress={onPut}
          className="min-h-12 flex-1 items-center justify-center rounded-[14px] bg-accent-primary px-3"
        >
          <T numberOfLines={1} className="font-semibold text-onattention">
            {words.putIn(to.name)}
          </T>
        </Press>
      </View>
    </Animated.View>
  )
}

export function TicketSheet({
  card,
  columns,
  canMove,
  onClose,
}: {
  card?: Card
  columns: Column[]
  canMove: boolean
  onClose: () => void
}) {
  const router = useRouter()
  const rows = useConversations().data ?? []
  const workChat = useCardChat(card)
  // The sheet slides away with the card it was opened with.
  const [shown, setShown] = useState(card)

  if (card && card !== shown) setShown(card)
  if (!shown) return null
  const words = copy().work
  const { bot } = shown
  const chat = shown.chat ? workChat : bot?.face && chatWith(bot.id, rows)
  const said = stateOf(shown)
  const place = columns.find(({ id }) => id === shown.column)

  return (
    <BottomSheet open={card !== undefined} title={shown.title} onClose={onClose}>
      <View className="px-6 pb-2">
        <View className="mb-5 flex-row items-center gap-2.5">
          {bot?.face && <Face of={bot.face} size={36} />}
          <T className="flex-1 text-secondary">
            {[shown.key, bot?.name ?? words.nobody, said].filter(Boolean).join(' · ')}
          </T>
        </View>
        {canMove ? (
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel={words.column}
            className="flex-row flex-wrap gap-2.5"
          >
            {columns.map((column) => (
              <View key={column.id} className="min-w-[45%] flex-1">
                <Choice
                  on={column.id === shown.column}
                  title={column.name}
                  onPress={() => {
                    if (column.id === shown.column) return
                    onClose()
                    void put(shown, column, place)
                  }}
                />
              </View>
            ))}
          </View>
        ) : (
          <T className="text-secondary">{place?.name}</T>
        )}
        {chat && (
          <BigButton
            className="mt-5"
            onPress={() => {
              onClose()
              router.push(`/chat/${chat}`)
            }}
          >
            {words.openChat}
          </BigButton>
        )}
      </View>
    </BottomSheet>
  )
}
