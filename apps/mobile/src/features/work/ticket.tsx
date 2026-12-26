// A card on the Board: lying in its column, in hand, and opened.
import { useRouter } from 'expo-router'
import { Ellipsis } from 'lucide-react-native'
import { useState } from 'react'
import { View } from 'react-native'

import { useConversations } from '../../api/hooks'
import { copy } from '../../copy'
import { BigButton, IconButton } from '../../kit/buttons'
import { Choice } from '../../kit/choice'
import { Face } from '../../kit/face'
import { haptics } from '../../kit/haptics'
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
  const { key, title, bot } = card
  const said = stateOf(card)

  return (
    <View className="min-h-[66px] flex-row items-center gap-2 border-b border-line-control/60 py-2">
      <Press
        delayLongPress={HOLD_MS}
        accessibilityLabel={[key, title, bot?.name, said].filter(Boolean).join(', ')}
        accessibilityHint={onHold ? copy().work.holdCard : undefined}
        onPress={onOpen}
        onLongPress={onHold}
        className="min-h-11 min-w-0 flex-1 justify-center"
      >
        <T className="text-[13px] text-tertiary">{key}</T>
        <T className="mt-1 text-[16px] font-medium leading-snug">{title}</T>
      </Press>
      {bot?.face && <Face of={bot.face} size={28} />}
      {onHold && (
        <IconButton icon={Ellipsis} label={`${copy().work.column} ${key}`} onPress={onHold} />
      )}
    </View>
  )
}

export function TicketSheet({
  card,
  columns,
  moving,
  canMove,
  onClose,
}: {
  moving?: boolean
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
    <BottomSheet
      open={card !== undefined}
      title={moving ? [copy().mobile.moveTicket, shown.key].join(' ') : shown.key}
      onClose={onClose}
    >
      <View className="px-6 pb-2">
        {!moving && (
          <>
            <T className="mb-3 text-[21px] font-semibold">{shown.title}</T>
            <View className="mb-5 flex-row items-center gap-2.5">
              {bot?.face && <Face of={bot.face} size={36} />}
              <T className="flex-1 text-secondary">
                {[bot?.name ?? words.nobody, said].filter(Boolean).join(' · ')}
              </T>
            </View>
          </>
        )}
        {canMove ? (
          <View accessibilityRole="radiogroup" accessibilityLabel={words.column} className="gap-2">
            {columns.map((column) => (
              <View key={column.id} className="w-full">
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
        {!moving && chat && (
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
