import { useRouter } from 'expo-router'
import {
  ArrowLeft,
  CodeXml,
  Folder,
  GitBranch,
  Search,
  Square,
  SquareTerminal,
  Users,
} from 'lucide-react-native'
import { useState } from 'react'
import { View } from 'react-native'

import { copy } from '../../copy'
import { IconButton } from '../../kit/buttons'
import { Faces } from '../../kit/face'
import { Icon } from '../../kit/icon'
import { useInsets } from '../../kit/insets'
import { Press } from '../../kit/press'
import { T } from '../../kit/text'
import { useOnline } from '../../kit/use-now'
import { Profile, WorkspaceMenu } from '../shell/workspace'

import { doing, stopRun } from './run-bar'

import type { Chat, Run } from './types'

export function ChatBar({
  id,
  chat,
  home,
  run,
  asked,
  queued,
  onOpen,
  onStop,
}: {
  id: string
  chat?: Chat
  home: boolean
  run?: Run
  asked: boolean
  queued: number
  onOpen: () => void
  onStop: () => Promise<void>
}) {
  const router = useRouter()
  const { top } = useInsets()
  const online = useOnline()
  const [stopping, setStopping] = useState(false)
  const words = copy()
  const faces = chat?.members.map((member) => member.face) ?? []
  const name =
    chat?.kind === 'task' ? (run?.name ?? chat.members[0]?.name ?? chat.title) : chat?.title
  const status = !online
    ? words.chat.offline
    : asked
      ? words.chat.asks
      : run
        ? [doing(run), queued && words.mobile.queueCount(queued)].filter(Boolean).join(' · ')
        : queued
          ? words.mobile.queued
          : chat?.progress
  const attention = asked || run?.asks
  const button = 'rounded-full border border-line-control bg-surface-raised'

  return (
    <View style={{ paddingTop: top }} className="px-4 pb-2">
      <View className="h-11 flex-row items-center justify-between">
        {home ? (
          <WorkspaceMenu />
        ) : (
          <IconButton
            className={button}
            icon={ArrowLeft}
            label={words.common.back}
            onPress={() =>
              router.canGoBack() ? router.back() : router.replace(chat?.code ? '/code' : '/')
            }
          />
        )}
        <View className={`flex-row items-center ${button}`}>
          {run?.canStop && (
            <IconButton
              icon={Square}
              label={words.chat.stop}
              disabled={stopping}
              onPress={() => {
                setStopping(true)
                void stopRun(onStop).finally(() => setStopping(false))
              }}
            />
          )}
          {chat?.code ? (
            <>
              {!run?.canStop && (
                <IconButton
                  icon={SquareTerminal}
                  label={words.mobile.terminal}
                  onPress={() => router.push(`/terminal/${id}`)}
                />
              )}
              <IconButton
                icon={GitBranch}
                label={words.code.changes}
                onPress={() => router.push(`/review/${id}`)}
              />
              <IconButton
                icon={Folder}
                label={words.mobile.files}
                onPress={() => router.push(`/project/${id}`)}
              />
            </>
          ) : (
            <>
              <IconButton
                icon={Search}
                label={words.search.title}
                onPress={() => router.push('/search')}
              />
              {home && !run?.canStop && <Profile />}
            </>
          )}
        </View>
      </View>
      {chat && (
        <View
          pointerEvents="box-none"
          className={`max-w-full items-center self-center ${chat.code ? 'mt-1' : '-mt-11'}`}
        >
          <Press onPress={onOpen} accessible={false}>
            {faces.length ? (
              <Faces of={faces} size={home ? 56 : 44} />
            ) : (
              <View className="size-11 items-center justify-center rounded-full bg-surface-sunken">
                <Icon of={chat.code ? CodeXml : Users} />
              </View>
            )}
          </Press>
          <Press
            onPress={onOpen}
            accessibilityLabel={[name, status].filter(Boolean).join(', ')}
            hitSlop={{ bottom: 6, left: 4, right: 4 }}
            accessibilityLiveRegion="polite"
            className="-mt-0.5 max-w-full flex-row items-center gap-1.5 rounded-full border border-line-control bg-surface-raised px-3 py-1.5"
          >
            {!!status && (
              <View
                className={`size-2 rounded-full ${!online ? 'bg-state-selected' : attention ? 'bg-accent-primary' : 'bg-status-success'}`}
              />
            )}
            <T numberOfLines={1} className="shrink text-[16px] font-semibold">
              {name}
            </T>
            {!!status && (
              <T
                numberOfLines={1}
                className={`shrink text-[15px] ${attention ? 'text-link' : 'text-secondary'}`}
              >
                {status}
              </T>
            )}
          </Press>
        </View>
      )}
    </View>
  )
}

export function TaskTitle({ chat }: { chat: Chat }) {
  return (
    <View className="mx-4 mb-1 rounded-[16px] bg-surface-sunken px-4 py-2.5">
      <T numberOfLines={2} className="font-semibold">
        {chat.title}
      </T>
      {chat.device && <T className="text-[13px] text-secondary">{chat.device.name}</T>}
    </View>
  )
}
