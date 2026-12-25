import { View } from 'react-native'

import { copy } from '../../copy'
import { Face } from '../../kit/face'
import { Press } from '../../kit/press'
import { T } from '../../kit/text'
import { titleOf } from '../deck/title'

import type { Decision } from '../deck/decisions'

/** What waits on this person, as the top of the same stack that the Deck opens. */
export function Waiting({ decisions, onOpen }: { decisions: Decision[]; onOpen: () => void }) {
  const words = copy().office
  const [first] = decisions

  if (!first)
    return (
      <T className="mx-5 mt-4 rounded-[20px] bg-surface-sunken px-5 py-6 text-secondary">
        {words.nothingWaits}
      </T>
    )
  const { bot } = first

  return (
    <Press onPress={onOpen} className="mx-4 mt-4 pb-4">
      {decisions.length > 2 && (
        <View className="absolute inset-x-7 bottom-0 h-16 rounded-[20px] bg-accent-primary/35" />
      )}
      {decisions.length > 1 && (
        <View className="absolute inset-x-3.5 bottom-2 h-16 rounded-[20px] bg-accent-primary/65" />
      )}
      <View className="flex-row items-center gap-3.5 rounded-[20px] bg-accent-primary p-4">
        <Face
          of={{ avatar: bot.avatar ?? first.sessionId, background: bot.background }}
          size={52}
          state="idle"
        />
        <View className="min-w-0 flex-1">
          <T className="text-[15px] text-onattention">
            {words.waits(bot.name, decisions.length - 1)}
          </T>
          <T
            numberOfLines={3}
            className="mt-0.5 text-[19px] font-semibold leading-snug text-onattention"
          >
            {titleOf(first)}
          </T>
        </View>
      </View>
    </Press>
  )
}
