import { X } from 'lucide-react-native'
import { View } from 'react-native'

import { copy } from '../../copy'
import { IconButton } from '../../kit/buttons'
import { snack } from '../../kit/snack'
import { T } from '../../kit/text'

/** What the Bot gets once its current reply is done. */
export function Queue({
  messages,
  onCancel,
}: {
  messages: readonly { id: string; text: string; mine: boolean }[]
  onCancel: (id: string) => Promise<void>
}) {
  const words = copy().chat

  if (!messages.length) return null

  return (
    <View className="mx-[19px] my-2 rounded-2xl border border-line-control/70 bg-surface-raised py-1.5 pl-4">
      <T className="pt-1 text-[13px] font-medium text-secondary">{words.queued}</T>
      {messages.map(({ id, text, mine }) => (
        <View key={id} className="min-h-11 flex-row items-center">
          <T numberOfLines={1} className="min-w-0 flex-1 text-[15px]">
            {text}
          </T>
          {mine && (
            <IconButton
              icon={X}
              label={words.unqueue}
              tone="text-tertiary"
              onPress={() =>
                void onCancel(id).catch(() => snack.show({ text: words.unqueueFailed }))
              }
            />
          )}
        </View>
      ))}
    </View>
  )
}
