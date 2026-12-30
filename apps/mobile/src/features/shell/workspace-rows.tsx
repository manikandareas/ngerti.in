import { useRouter } from 'expo-router'
import {
  ChevronDown,
  Pin,
  MessageCircle,
  Plus,
  Search,
  Server,
  Settings2,
  Users,
  X,
} from 'lucide-react-native'
import { FlatList, View } from 'react-native'

import { useConversations } from '../../api/hooks'
import { useServer } from '../../api/use-server'
import { copy } from '../../copy'
import { IconButton } from '../../kit/buttons'
import { Faces, Sprite } from '../../kit/face'
import { Icon } from '../../kit/icon'
import { Press } from '../../kit/press'
import { ProviderIcon } from '../../kit/provider-icon'
import { Row } from '../../kit/rows'
import { T } from '../../kit/text'
import { threads, waitingCounts } from '../chat/threads'
import { useDecisions } from '../deck/use-decisions'

import { useFavorites } from './favorites'

export function WorkspaceRows({
  close,
  setSheet,
}: {
  close: () => void
  setSheet: (sheet: 'start' | 'servers') => void
}) {
  const words = copy()
  const router = useRouter()
  const { waiting } = useDecisions()
  const { data } = useConversations()
  const server = useServer()?.server
  const { position, manage } = useFavorites()
  const rows = threads(data ?? [], new Set(waiting.map((d) => d.sessionId)))

  const pins = rows
    .filter((t) => !t.group && position(t) >= 0)
    .sort((a, b) => position(a) - position(b))
  const list = [
    ...(pins.length ? ['pins', ...pins] : []),
    'recent',
    ...rows.filter((t) => t.group || position(t) < 0),
  ]
  const counts = waitingCounts(data ?? [], waiting)
  const choose = (next: () => void) => {
    close()
    next()
  }
  const go = (path: `/${string}`) => choose(() => router.navigate(path))

  return (
    <>
      <View className="mx-1.5 mb-2 min-h-[54px] flex-row items-center gap-2">
        <Sprite avatar="mochi" size={32} />
        <T className="flex-1 text-[21px] font-semibold tracking-[-0.7px]">Ngertiin</T>
        <Press
          className="size-8 items-center justify-center rounded-full bg-surface-sunken"
          hitSlop={6}
          accessibilityLabel={words.common.close}
          onPress={close}
        >
          <Icon of={X} size={17} className="text-secondary" />
        </Press>
      </View>
      <FlatList
        className="flex-1"
        showsVerticalScrollIndicator={false}
        data={list}
        keyExtractor={(item) => (typeof item === 'string' ? item : item.id)}
        ListHeaderComponent={
          <>
            <Row
              drawer
              lead={<Icon of={Server} size={21} className="text-secondary" />}
              title={server?.name}
              note={words.servers.change}
              end={<Icon of={ChevronDown} size={17} />}
              onPress={() => choose(() => setSheet('servers'))}
            />
            <View className="mt-1.5 rounded-[15px] bg-surface-sunken">
              <View
                pointerEvents="none"
                className="absolute inset-0 rounded-[15px] border border-line-control/60"
              />
              <Row
                drawer
                title={words.mobile.all}
                lead={<Icon of={MessageCircle} size={21} className="text-link" />}
                end={<Icon of={Search} size={18} className="text-secondary" />}
                onPress={() => go('/chats')}
              />
            </View>
          </>
        }
        renderItem={({ item }) => {
          if (typeof item === 'string') {
            const pinned = item === 'pins'

            return (
              <View className="mt-[18px] flex-row items-center justify-between pl-2.5">
                <T accessibilityRole="header" className="text-[14px] font-semibold text-secondary">
                  {pinned ? words.mobile.pinned : words.mobile.recent}
                </T>
                {pinned ? (
                  <Icon of={Pin} size={16} className="my-3 mr-3 text-secondary" />
                ) : (
                  <IconButton
                    icon={Plus}
                    tone="text-secondary"
                    label={words.mobile.start}
                    onPress={() => choose(() => setSheet('start'))}
                  />
                )}
              </View>
            )
          }
          const t = item
          const group = t.group
          const count = counts.get(t.bot?.sessionId ?? t.id)

          return (
            <Row
              drawer
              lines={1}
              title={t.title}
              note={t.state === 'working' ? words.mobile.working : t.last?.text?.slice(0, 70)}
              onLongPress={group ? undefined : () => manage(t)}
              lead={
                !group && t.faces.length ? (
                  <Faces of={t.faces} size={34} />
                ) : (
                  <View className="size-[34px] items-center justify-center rounded-full bg-surface-sunken">
                    <Icon of={Users} size={20} className="text-secondary" />
                  </View>
                )
              }
              end={
                count ? (
                  <T className="text-[13px] font-medium text-link">
                    {words.mobile.waitingCount(count)}
                  </T>
                ) : t.unread ? (
                  <View className="size-2 rounded-full bg-accent-primary" />
                ) : t.bot?.agentRuntime ? (
                  <ProviderIcon of={t.bot.agentRuntime} size={15} />
                ) : null
              }
              onPress={() => go(`/chat/${t.id}`)}
            />
          )
        }}
      />
      <View className="mx-2.5 mb-1 mt-2 border-t border-line-control/60" />
      <Row
        drawer
        lead={<Icon of={Settings2} size={21} className="text-secondary" />}
        title={words.mobile.settings}
        onPress={() => go('/account')}
      />
    </>
  )
}
