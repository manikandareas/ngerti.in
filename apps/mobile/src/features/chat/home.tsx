import { useRouter } from 'expo-router'
import { Laptop, Plus } from 'lucide-react-native'
import { View } from 'react-native'

import { useConversations } from '../../api/hooks'
import { useServer } from '../../api/use-server'
import { copy } from '../../copy'
import { TabHeader } from '../../kit/bars'
import { BigButton } from '../../kit/buttons'
import { Sprite } from '../../kit/face'
import { useInsets } from '../../kit/insets'
import { Failed, LoadingRows } from '../../kit/state'
import { T } from '../../kit/text'
import { Profile, WorkspaceMenu } from '../shell/workspace'

import { ChatScreen } from './screen'
import { threads } from './threads'

export function Home() {
  const router = useRouter()
  const server = useServer()?.server
  const { clear } = useInsets()
  const { data, isError, refetch } = useConversations()
  const list = threads(data ?? [], new Set())
  const first = list.find((t) => t.bot?.isChiefOfStaff) ?? list.find((t) => t.bot) ?? list[0]
  const words = copy()

  if (first) return <ChatScreen home key={first.id} server={server?.id} id={first.id} />

  return (
    <View className="flex-1 bg-surface-canvas" style={{ paddingBottom: clear }}>
      <TabHeader title={server?.name ?? 'Ngertiin'} left={<WorkspaceMenu />}>
        <Profile />
      </TabHeader>
      {!data ? (
        isError ? (
          <Failed onRetry={() => void refetch()} />
        ) : (
          <LoadingRows rows={4} />
        )
      ) : (
        <View className="flex-1 items-center justify-center gap-3 px-6">
          <Sprite avatar="luna" size={104} />
          <T className="text-center text-[23px] font-semibold">{words.mobile.welcome}</T>
          <T className="pb-3 text-center leading-relaxed text-secondary">{words.mobile.intro}</T>
          <BigButton className="w-full" icon={Plus} onPress={() => router.push('/bot/new')}>
            {words.newBot.title}
          </BigButton>
          <BigButton
            className="w-full"
            tone="quiet"
            icon={Laptop}
            onPress={() => router.push('/account/computers')}
          >
            {words.account.pages.computers[0]}
          </BigButton>
        </View>
      )}
    </View>
  )
}
