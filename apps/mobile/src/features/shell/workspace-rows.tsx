import { useRouter } from 'expo-router'
import {
  ChevronDown,
  Laptop,
  MessageCircle,
  Plus,
  Search,
  Server,
  Settings2,
  Users,
  X,
} from 'lucide-react-native'
import { useMemo } from 'react'
import { FlatList, View } from 'react-native'

import { useConversations } from '../../api/hooks'
import { useServer } from '../../api/use-server'
import { copy } from '../../copy'
import { IconButton } from '../../kit/buttons'
import { Faces, Sprite } from '../../kit/face'
import { Icon } from '../../kit/icon'
import { Press } from '../../kit/press'
import { Row } from '../../kit/rows'
import { T } from '../../kit/text'
import { threads, waitingCounts } from '../chat/threads'
import { useDecisions } from '../deck/use-decisions'

export function WorkspaceRows({
  close,
  setSheet,
}: {
  close: () => void
  setSheet: (sheet: 'group' | 'servers') => void
}) {
  const words = copy()
  const router = useRouter()
  const { waiting } = useDecisions()
  const { data } = useConversations()
  const server = useServer()?.server
  const list = useMemo(() => {
    const rows = threads(data ?? [], new Set(waiting.map((d) => d.sessionId)))

    return ['bots', ...rows.filter((t) => !t.group), 'groups', ...rows.filter((t) => t.group)]
  }, [data, waiting])
  const counts = useMemo(() => waitingCounts(data ?? [], waiting), [data, waiting])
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
            const group = item === 'groups'

            return (
              <View className={group ? 'mt-5' : 'mt-[18px]'}>
                <View className="flex-row items-center justify-between pl-2.5">
                  <T
                    accessibilityRole="header"
                    className="text-[14px] font-semibold text-secondary"
                  >
                    {group ? words.mobile.groups : words.search.bots}
                  </T>
                  <IconButton
                    icon={Plus}
                    tone="text-secondary"
                    label={group ? words.mobile.newGroup : words.newBot.title}
                    onPress={group ? () => choose(() => setSheet('group')) : () => go('/bot/new')}
                  />
                </View>
              </View>
            )
          }
          const t = item
          const group = t.group
          const count = counts.get(t.bot?.sessionId ?? t.id)

          return (
            <Row
              drawer
              title={t.title}
              lead={
                !group && t.faces.length ? (
                  <Faces of={t.faces} size={34} />
                ) : (
                  <Icon of={Users} size={21} className="text-secondary" />
                )
              }
              end={
                count ? (
                  <T className="text-[13px] font-medium text-link">
                    {words.mobile.waitingCount(count)}
                  </T>
                ) : t.unread ? (
                  <View className="size-2 rounded-full bg-accent-primary" />
                ) : null
              }
              onPress={() => go(t.bot?.isChiefOfStaff ? '/' : `/chat/${t.id}`)}
            />
          )
        }}
        ListFooterComponent={
          <View className="mt-4">
            <View className="mx-2.5 mb-2 border-t border-line-control/60" />
            <Row
              drawer
              lead={<Icon of={Laptop} size={21} className="text-secondary" />}
              title={words.account.pages.computers[0]}
              onPress={() => go('/account/computers')}
            />
            <Row
              drawer
              lead={<Icon of={Settings2} size={21} className="text-secondary" />}
              title={words.mobile.settings}
              onPress={() => go('/account')}
            />
          </View>
        }
      />
    </>
  )
}
