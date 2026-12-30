import { FlashList } from '@shopify/flash-list'
import { useCallback, useMemo } from 'react'
import { View } from 'react-native'
import { KeyboardChatScrollView } from 'react-native-keyboard-controller'
import { useCSSVariable } from 'uniwind'

import { copy } from '../../copy'
import { Sprite } from '../../kit/face'
import { Empty } from '../../kit/state'
import { useNow } from '../../kit/use-now'

import { ChatIntro } from './chat-bar'
import { itemsOf } from './items'
import { WorkCard } from './linked'
import { Message, useArrival } from './message'
import { ChatNotice, TaskPreview } from './notice'
import { Queue } from './queue'
import { RunPreview } from './run-preview'
import { Typing } from './typing'

import type { Item } from './items'
import type { Chat, Post } from './types'
import type { useChat } from './use-chat'
import type { useLinked, Work } from './use-linked'
import type { Decision } from '../deck/decisions'
import type { FlashListRef } from '@shopify/flash-list'
import type { Ref } from 'react'
import type { KeyboardChatScrollViewProps } from 'react-native-keyboard-controller'
const Gap = () => <View className="h-4" />

export function ChatList({
  list,
  data,
  chat,
  asked,
  linked,
  home,
  focused,
  atEnd,
  bottom,
  setAtEnd,
  dm,
  sending,
  onReply: answers,
  onHold: setHeld,
  onSteps,
  onRun,
  onRevise,
}: {
  list: Ref<FlashListRef<Item>>
  data: ReturnType<typeof useChat>
  chat: Chat
  asked: Decision[]
  linked: ReturnType<typeof useLinked>
  home: boolean
  focused: boolean
  atEnd: boolean
  bottom: number
  setAtEnd: (end: boolean) => void
  dm?: boolean
  sending: boolean
  onReply?: (p: Post) => void
  onHold: (p: Post) => void
  onSteps: (p: Post) => void
  onRun: (id: string) => void
  onRevise?: (work: Work) => void
}) {
  const { posts, firstUnread, older, runs, queue, channel } = data
  const { work } = linked
  const { id } = chat
  const last = posts.at(-1)?.id
  const now = useNow(60000, focused)
  const words = copy().chat
  const spinner = useCSSVariable('--color-tertiary') as string
  const arrival = useArrival(posts.at(-1), true, focused && atEnd)
  const [run] = runs
  const items = useMemo(
    () => itemsOf(posts, firstUnread, asked, channel ? work : undefined),
    [posts, firstUnread, asked, channel, work],
  )
  const first = items.findIndex(({ type }) => type === 'fresh')
  const Scroll = useCallback(
    (props: KeyboardChatScrollViewProps) => (
      <KeyboardChatScrollView
        {...props}
        offset={bottom}
        keyboardDismissMode="interactive"
        // A button in the chat answers at once, also while the keyboard is up.
        keyboardShouldPersistTaps="handled"
        onEndVisible={setAtEnd}
      />
    ),
    [bottom],
  )

  return (
    <View className="flex-1">
      <FlashList
        ref={list}
        data={items}
        extraData={now}
        keyExtractor={({ key }) => key}
        getItemType={(item) =>
          item.type === 'post' ? `post:${item.post.mine ? 'mine' : 'theirs'}` : item.type
        }
        renderScrollComponent={Scroll}
        contentContainerStyle={{ paddingBottom: 14 }}
        initialScrollIndex={first > 0 ? first : undefined}
        maintainVisibleContentPosition={{
          autoscrollToBottomThreshold: 0.2,
          startRenderingFromBottom: first <= 0,
        }}
        onStartReached={() => {
          if (older.more && !older.loading) older.load()
        }}
        onStartReachedThreshold={0.6}
        ListHeaderComponent={
          <ChatIntro
            linked={!channel && work.some((w) => w.sessionId === id)}
            chat={chat}
            loading={older.loading}
            spinner={spinner}
          />
        }
        ListFooterComponent={
          <>
            {dm && chat.members[0] && (
              <Typing
                key={posts.findLast((p) => !p.mine && p.parts[0]?.type !== 'notice')?.id ?? id}
                bot={chat.members[0]}
                id={id}
                pending={
                  data.pending ||
                  (sending && !!posts.at(-1)?.mine) ||
                  (!!run && !run.asks && !run.steps.length)
                }
              />
            )}
            {run?.steps.length ? (
              <RunPreview run={run} onOpen={() => onRun(run.sessionId)} />
            ) : chat.code && !run ? (
              <TaskPreview id={id} compact />
            ) : null}
            <Queue messages={queue} onCancel={data.unqueue} />
          </>
        }
        ListEmptyComponent={
          <Empty art={chat.members[0] && <Sprite {...chat.members[0].face} size={112} />}>
            {words.empty(chat.title)}
          </Empty>
        }
        ItemSeparatorComponent={Gap}
        renderItem={({ item, target }) =>
          item.type === 'work' ? (
            <WorkCard row={item.work} origin={id} control={linked.control} onReply={onRevise} />
          ) : item.type === 'post' ? (
            <Message
              fresh={target === 'Cell' && arrival === item.key}
              place={data.livePlace}
              post={item.post}
              quote={item.quote}
              sessionId={id}
              group={chat.kind === 'group' || chat.code}
              onReply={answers}
              onHold={setHeld}
              onSteps={onSteps}
            />
          ) : (
            <ChatNotice item={item} home={home} now={now} last={last} />
          )
        }
      />
    </View>
  )
}
