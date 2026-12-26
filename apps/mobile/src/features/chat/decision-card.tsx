import { useRouter } from 'expo-router'
import { View } from 'react-native'
import { KeyboardController } from 'react-native-keyboard-controller'

import { copy } from '../../copy'
import { Press } from '../../kit/press'
import { T } from '../../kit/text'
import { titleOf } from '../deck/title'

import type { Decision } from '../deck/decisions'

/** Something in this chat waits for its reader. It is decided in the Deck, at this card. */
export function DecisionCard({ decision }: { decision: Decision }) {
  const router = useRouter()
  const command = decision.permission?.command

  async function decide() {
    // A chat that is covered while its keyboard closes comes back scrolled away from the end.
    await KeyboardController.dismiss()
    router.push({ pathname: '/deck', params: { key: decision.key } })
  }

  return (
    <View className="flex-row px-4">
      <View className="w-full gap-2.5 rounded-[22px] border border-line-control bg-surface-raised p-4">
        <T className="font-semibold leading-snug">{titleOf(decision)}</T>
        {command && (
          <View className="rounded-[12px] bg-[#16151d] px-3 py-2">
            <T numberOfLines={4} className="font-mono text-[13px] leading-[19px] text-[#f3f1ff]">
              {command}
            </T>
          </View>
        )}
        <Press
          onPress={() => void decide()}
          className="min-h-11 items-center justify-center rounded-full bg-action-primary px-4"
        >
          <T className="text-[15px] font-semibold text-inverse">{copy().chat.decide}</T>
        </Press>
      </View>
    </View>
  )
}
