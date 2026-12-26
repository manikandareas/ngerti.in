import { useRouter } from 'expo-router'
import {
  CircleHelp,
  Laptop,
  Menu,
  MessageCircle,
  Plus,
  Search,
  Server,
  Settings2,
  Users,
  X,
} from 'lucide-react-native'
import { useRef, useState } from 'react'
import { Modal, Platform, Pressable, ScrollView, View } from 'react-native'

import { useConversations } from '../../api/hooks'
import { useServer } from '../../api/use-server'
import { copy } from '../../copy'
import { IconButton } from '../../kit/buttons'
import { Faces } from '../../kit/face'
import { Icon } from '../../kit/icon'
import { useInsets } from '../../kit/insets'
import { Press } from '../../kit/press'
import { Heading, Row } from '../../kit/rows'
import { BottomSheet } from '../../kit/sheet'
import { T } from '../../kit/text'
import { threads } from '../chat/threads'
import { useDecisions } from '../deck/use-decisions'

import { ServerSheet } from './server-sheet'
import { GroupForm } from './start-sheet'

export function Profile() {
  const server = useServer()?.server
  const router = useRouter()

  return (
    <Press
      accessibilityLabel={copy().mobile.settings}
      onPress={() => router.push('/account')}
      className="size-11 items-center justify-center rounded-full border border-line-control bg-surface-raised"
    >
      <T className="text-[15px] font-semibold">
        {(server?.user.name || server?.name || 'N')
          .trim()
          .split(/\s+/)
          .slice(0, 2)
          .map((word) => Array.from(word)[0])
          .join('')
          .toUpperCase()}
      </T>
    </Press>
  )
}

export function WorkspaceMenu() {
  const { top, bottom } = useInsets()
  const { waiting } = useDecisions()
  const { data } = useConversations()
  const server = useServer()?.server
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [sheet, setSheet] = useState<'servers' | 'group'>()
  const pending = useRef<() => void>(undefined)
  const words = copy()
  const list = open ? threads(data ?? [], new Set(waiting.map((d) => d.sessionId))) : []
  const dismiss = () => {
    pending.current?.()
    pending.current = undefined
  }
  const choose = (next: () => void) => {
    setOpen(false)
    if (Platform.OS === 'ios') pending.current = next
    else next()
  }
  const go = (path: `/${string}`) => choose(() => router.navigate(path))

  return (
    <>
      <View>
        <IconButton
          icon={Menu}
          label={words.mobile.menu}
          onPress={() => setOpen(true)}
          className="border border-line-control bg-surface-raised"
        />
        {!!waiting.length && (
          <View
            pointerEvents="none"
            className="absolute right-0.5 top-0.5 size-2.5 rounded-full bg-accent-primary"
          />
        )}
      </View>
      <Modal
        transparent
        visible={open}
        animationType="fade"
        onRequestClose={() => setOpen(false)}
        onDismiss={dismiss}
      >
        <View className="flex-1 flex-row bg-black/50">
          <View
            style={{ paddingTop: top, paddingBottom: bottom }}
            className="w-[84%] max-w-[390px] border-r border-line-control bg-surface-canvas"
          >
            <View className="flex-row items-center justify-between px-5">
              <T className="text-[22px] font-semibold">Ngertiin</T>
              <IconButton icon={X} label={words.common.close} onPress={() => setOpen(false)} />
            </View>
            <ScrollView>
              <Row
                lead={<Icon of={Server} />}
                title={server?.name}
                note={words.servers.change}
                onPress={() => choose(() => setSheet('servers'))}
              />
              <View className="mx-2 rounded-full bg-state-selected">
                <Row
                  title={words.mobile.all}
                  lead={<Icon of={MessageCircle} />}
                  end={<Icon of={Search} size={19} />}
                  onPress={() => go('/chats')}
                />
              </View>
              {!!waiting.length && (
                <Row
                  title={words.tabs.waiting(waiting.length)}
                  lead={<Icon of={CircleHelp} className="text-link" />}
                  onPress={() => go('/deck')}
                />
              )}
              {[false, true].map((group) => (
                <View key={String(group)}>
                  <Heading
                    end={
                      <IconButton
                        icon={Plus}
                        label={group ? words.mobile.newGroup : words.newBot.title}
                        onPress={
                          group ? () => choose(() => setSheet('group')) : () => go('/bot/new')
                        }
                      />
                    }
                  >
                    {group ? words.mobile.groups : words.search.bots}
                  </Heading>
                  {list
                    .filter((t) => t.group === group)
                    .map((t) => (
                      <Row
                        key={t.id}
                        title={t.title}
                        lead={
                          t.faces.length ? <Faces of={t.faces} size={33} /> : <Icon of={Users} />
                        }
                        end={
                          t.unread || t.state === 'asks' ? (
                            <View className="size-2 rounded-full bg-accent-primary" />
                          ) : null
                        }
                        onPress={() => go(t.bot?.isChiefOfStaff ? '/' : `/chat/${t.id}`)}
                      />
                    ))}
                </View>
              ))}
            </ScrollView>
            <Row
              lead={<Icon of={Laptop} />}
              title={words.account.pages.computers[0]}
              onPress={() => go('/account/computers')}
            />
            <Row
              lead={<Icon of={Settings2} />}
              title={words.mobile.settings}
              onPress={() => go('/account')}
            />
          </View>
          <Pressable
            accessibilityLabel={words.common.close}
            className="flex-1"
            onPress={() => setOpen(false)}
          />
        </View>
      </Modal>
      <ServerSheet open={sheet === 'servers'} onClose={() => setSheet(undefined)} />
      <BottomSheet
        open={sheet === 'group'}
        title={words.mobile.newGroup}
        onClose={() => setSheet(undefined)}
        onGone={dismiss}
      >
        {sheet === 'group' && (
          <GroupForm
            onCreated={(id) => {
              pending.current = () => router.push(`/chat/${id}`)
              setSheet(undefined)
            }}
          />
        )}
      </BottomSheet>
    </>
  )
}
