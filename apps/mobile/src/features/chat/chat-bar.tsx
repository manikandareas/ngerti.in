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
import { ActivityIndicator, View } from 'react-native'

import { useConversations } from '../../api/hooks'
import { copy } from '../../copy'
import { IconButton } from '../../kit/buttons'
import { Faces } from '../../kit/face'
import { Icon } from '../../kit/icon'
import { useInsets } from '../../kit/insets'
import { Press } from '../../kit/press'
import { T } from '../../kit/text'
import { useOnline } from '../../kit/use-now'
import { useProjects } from '../code/groups'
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
  onHeight,
}: {
  id: string
  chat?: Chat
  home: boolean
  run?: Run
  asked: boolean
  queued: number
  onOpen: () => void
  onStop: () => Promise<void>
  onHeight: (height: number) => void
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
      ? words.chat.pending
      : run
        ? [doing(run), queued && words.mobile.queueCount(queued)].filter(Boolean).join(' · ')
        : queued
          ? words.mobile.queued
          : chat?.progress
  const attention = asked || run?.asks
  const button =
    'rounded-full border border-line-control/70 bg-surface-raised shadow-[0_1px_4px_rgba(0,0,0,0.055)]'

  return (
    <View
      pointerEvents="box-none"
      style={{ top }}
      onLayout={({ nativeEvent }) => onHeight(nativeEvent.layout.height)}
      className="absolute inset-x-0 z-10 bg-transparent pb-2"
    >
      <View pointerEvents="box-none" className="mx-4 h-11 flex-row items-center justify-between">
        {home ? (
          <WorkspaceMenu className={button} />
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
        {chat && (
          <View
            pointerEvents="box-none"
            className="mx-2 min-w-0 flex-1 flex-row items-center justify-center"
          >
            {!chat.code && (home || run?.canStop) && <View className="w-11 shrink" />}
            <Press
              onPress={onOpen}
              accessibilityLabel={[name, status].filter(Boolean).join(', ')}
              accessibilityLiveRegion="polite"
              className={`h-11 max-w-full flex-row items-center gap-1.5 pl-1 pr-3 ${button}`}
            >
              <View className="size-7 shrink-0 items-center justify-center">
                {faces.length ? (
                  <Faces of={faces} size={28} />
                ) : (
                  <Icon of={chat.code ? CodeXml : Users} size={18} />
                )}
              </View>
              <T
                numberOfLines={1}
                className={`text-[15px] font-semibold ${status ? 'max-w-[45%] shrink-0' : 'shrink'}`}
              >
                {name}
              </T>
              {!!status && (
                <>
                  <View
                    className={`size-1.5 shrink-0 rounded-full ${!online ? 'bg-state-selected' : attention ? 'bg-status-warning' : 'bg-status-success'}`}
                  />
                  <T numberOfLines={1} className="shrink text-[13px] text-secondary">
                    {status}
                  </T>
                </>
              )}
            </Press>
          </View>
        )}
        <View className={`h-11 flex-row items-center ${button}`}>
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
              {home && !run?.canStop && <Profile embedded />}
            </>
          )}
        </View>
      </View>
    </View>
  )
}

export function ChatIntro({
  chat,
  header,
  loading,
  spinner,
}: {
  chat: Chat
  header: number
  loading: boolean
  spinner: string
}) {
  return (
    <View style={{ paddingTop: header + 12 }}>
      {loading && <ActivityIndicator color={spinner} className="py-4" />}
      {chat.kind === 'task' && (
        <View className="items-center gap-1 px-6 pb-4">
          <T numberOfLines={2} className="text-center text-[20px] font-semibold tracking-[-0.5px]">
            {chat.title}
          </T>
          {chat.code ? (
            <ProjectNote chat={chat} />
          ) : (
            chat.device && <T className="text-[14px] text-secondary">{chat.device.name}</T>
          )}
        </View>
      )}
    </View>
  )
}

function ProjectNote({ chat }: { chat: Chat }) {
  const projectId = useConversations().data?.find((row) => row.sessionId === chat.id)?.workspace
    ?.projectId
  const project = useProjects().data?.find((row) => row.id === projectId)
  const note = [project?.name, chat.device?.name].filter(Boolean).join(' · ')

  return note ? (
    <T numberOfLines={1} className="text-[14px] text-secondary">
      {note}
    </T>
  ) : null
}
