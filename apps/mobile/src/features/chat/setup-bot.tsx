import { openBrowserAsync } from 'expo-web-browser'
import { View } from 'react-native'

import { useServerConfig } from '../../api/config'
import { useConversations } from '../../api/hooks'
import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { snack } from '../../kit/snack'
import { T } from '../../kit/text'

export function SetupBot() {
  const web = useServerConfig().data?.webUrl
  const { refetch } = useConversations()
  const words = copy().chat

  return (
    <View className="gap-2 px-4 py-2">
      <T className="text-center text-secondary">{words.setup}</T>
      <BigButton
        tone="quiet"
        onPress={async () => {
          if (web) {
            try {
              await openBrowserAsync(web)
            } catch {
              snack.show({ text: copy().common.failed })
            }
          }
          await refetch()
        }}
      >
        {web ? words.setupAction : copy().common.retry}
      </BigButton>
    </View>
  )
}
