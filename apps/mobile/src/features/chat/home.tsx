import { useRouter } from 'expo-router'
import { Laptop, Plus, Settings2 } from 'lucide-react-native'
import { View } from 'react-native'

import { useConversations } from '../../api/hooks'
import { useServer } from '../../api/use-server'
import { copy } from '../../copy'
import { TabHeader } from '../../kit/bars'
import { Sprite } from '../../kit/face'
import { useInsets } from '../../kit/insets'
import { ActionRow } from '../../kit/rows'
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
          <Sprite avatar="mochi" size={92} />
          <T className="text-center text-[23px] font-semibold">{words.mobile.welcome}</T>
          <T className="pb-3 text-center leading-relaxed text-secondary">{words.mobile.intro}</T>
          <View className="w-full rounded-2xl bg-surface-sunken">
            <ActionRow
              icon={Plus}
              title={words.newBot.title}
              onPress={() => router.push('/bot/new')}
            />
            <ActionRow
              icon={Laptop}
              title={words.account.pages.computers[0]}
              onPress={() => router.push('/account/computers')}
            />
            <ActionRow
              icon={Settings2}
              title={words.mobile.settings}
              onPress={() => router.push('/account')}
            />
          </View>
        </View>
      )}
    </View>
  )
}
