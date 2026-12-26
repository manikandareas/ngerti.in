// A chat: with one Bot, with several, or inside a Task.
import { FlashList } from '@shopify/flash-list'
import { useIsFocused, useRouter } from 'expo-router'
import { ArrowDown } from 'lucide-react-native'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { KeyboardChatScrollView, KeyboardStickyView } from 'react-native-keyboard-controller'
import { useCSSVariable } from 'uniwind'

import { copy } from '../../copy'
import { IconButton } from '../../kit/buttons'
import { Sprite } from '../../kit/face'
import { useInsets } from '../../kit/insets'
import { snack } from '../../kit/snack'
import { Empty, Failed, LoadingRows } from '../../kit/state'
import { T } from '../../kit/text'
import { useNow } from '../../kit/use-now'
import { RuntimeButton } from '../bots/runtime-sheet'
import { useDecisions } from '../deck/use-decisions'
import { ChatDock } from '../shell/tab-bar'

import { AddSheet } from './add-sheet'
import { Bubble } from './bubble'
import { ChatBar, TaskTitle } from './chat-bar'
import { Composer, replyTo } from './composer'
import { DecisionCard } from './decision-card'
import { HoldSheet } from './hold-sheet'
import { itemsOf } from './items'
import { dayName, Line, EventBar } from './notice'
import { ChatDetails } from './run-sheet'
import { SetupBot } from './setup-bot'
import { useChat } from './use-chat'

import type { ComposerHandle } from './composer'
import type { Item } from './items'
import type { Post } from './types'
import type { FlashListRef } from '@shopify/flash-list'
import type { KeyboardChatScrollViewProps } from 'react-native-keyboard-controller'

const READ_AFTER_MS = 1000
const NONE: Post[] = []

type ChatScreenProps = {
  id: string
  home?: boolean
  server?: string
  compose?: boolean
  showRun?: boolean
}

export function ChatScreen({ id, server, compose, showRun, home = false }: ChatScreenProps) {
  const focused = useIsFocused()
  const router = useRouter()
  const insets = useInsets()
  const now = useNow(60_000, focused)
  const { waiting } = useDecisions()
  const data = useChat(id)
  const { status, chat, posts, firstUnread, older, runs, queue, markRead } = data
  const list = useRef<FlashListRef<Item>>(null)
  const composer = useRef<ComposerHandle>(null)
  const tall = useRef(0)
  const [reply, setReply] = useState<ReturnType<typeof replyTo>>()
  const [held, setHeld] = useState<Post>()
  const [adding, setAdding] = useState(false)
  const [atEnd, setAtEnd] = useState(true)
  /** Whose steps the sheet shows: a reply that runs, or a message that has ended. */
  const [looking, setLooking] = useState<{ run?: string; post?: Post }>()
  const spinner = useCSSVariable('--color-tertiary') as string
  const words = copy().chat
  const asked = useMemo(() => {
    const agents = [id, chat?.botId, ...runs.map(({ sessionId }) => sessionId)]

    return waiting.filter(({ sessionId }) => agents.includes(sessionId))
  }, [waiting, id, chat?.botId, runs])
  const items = useMemo(
    () => itemsOf(status === 'ready' ? posts : NONE, firstUnread, asked),
    [status, posts, firstUnread, asked],
  )
  const last = posts.at(-1)?.id
  const [run] = runs
  const task = chat?.kind === 'task'
  const dock = home || !task
  const bottom = dock ? insets.tabs : insets.bottom
  const [openRun, setOpenRun] = useState(showRun)

  // Consume the link once, even when its run already ended.
  if (openRun && status === 'ready') {
    setOpenRun(false)
    if (run) setLooking({ run: run.sessionId })
  }

  useEffect(() => {
    if (!focused || !last || !atEnd) return
    const timer = setTimeout(markRead, READ_AFTER_MS)

    return () => clearTimeout(timer)
  }, [focused, last, atEnd, markRead])

  const onReply = useCallback((post: Post) => {
    setReply(replyTo(post))
    composer.current?.focus()
  }, [])
  const onSteps = useCallback((post: Post) => setLooking({ post }), [])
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

  async function steer(text: string, sessionId?: string) {
    try {
      await data.steer(text, sessionId)
      snack.show({ text: words.steered })
    } catch (error) {
      snack.show({ text: words.steerFailed })
      throw error
    }
  }
  const writable = chat?.canWrite && !chat.needsSetup
  const answers = writable && !task ? onReply : undefined
  const steered = task && run?.canSteer ? (text: string) => steer(text, run.sessionId) : undefined
  const first = items.findIndex(({ type }) => type === 'fresh')

  return (
    <View className="flex-1 bg-surface-canvas">
      <ChatBar
        id={id}
        chat={chat}
        home={home}
        run={run}
        asked={!!asked.length}
        queued={queue.length}
        onOpen={() => {
          if (chat?.kind === 'bot' && chat.botId && !run && !asked.length && !queue.length)
            router.push(`/bot/${chat.botId}`)
          else setLooking({ run: run?.sessionId })
        }}
        onStop={() => data.stop(run?.sessionId)}
      />
      {task && <TaskTitle chat={chat} />}
      {status === 'loading' ? (
        <View className="flex-1 justify-end pb-6">
          <LoadingRows rows={4} />
        </View>
      ) : status === 'failed' ? (
        <View className="flex-1 justify-center">
          <Failed onRetry={() => void data.refresh()} />
        </View>
      ) : status === 'gone' || !chat ? (
        <View className="flex-1 justify-center">
          <Empty art={<Sprite avatar="luna" size={112} />}>{words.gone}</Empty>
        </View>
      ) : (
        <>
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
              contentContainerStyle={{ paddingTop: 12, paddingBottom: 14 }}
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
                older.loading ? <ActivityIndicator color={spinner} className="py-4" /> : null
              }
              ListEmptyComponent={
                <Empty art={chat.members[0] && <Sprite {...chat.members[0].face} size={112} />}>
                  {words.empty(chat.title)}
                </Empty>
              }
              ItemSeparatorComponent={Gap}
              renderItem={({ item }) => {
                switch (item.type) {
                  case 'post':
                    return (
                      <Bubble
                        post={item.post}
                        quote={item.quote}
                        sessionId={id}
                        group={chat.kind === 'group'}
                        onReply={answers}
                        onHold={setHeld}
                        onSteps={onSteps}
                      />
                    )
                  case 'decision':
                    return <DecisionCard decision={item.decision} />
                  case 'day':
                    return <Line>{dayName(item.at, now)}</Line>
                  case 'fresh':
                    return <Line strong>{words.fresh}</Line>
                  case 'notice':
                    return <EventBar part={item.part} />
                }
              }}
            />
          </View>
          <KeyboardStickyView offset={{ opened: bottom }}>
            <View
              // The newest message stays in view when a picture or a second line makes this taller.
              onLayout={({ nativeEvent: { layout } }) => {
                // The first time is not a change: the list opens at what is new.
                if (atEnd && tall.current) list.current?.scrollToEnd({ animated: false })
                tall.current = layout.height
              }}
              style={{ paddingBottom: bottom + 4 }}
              className="bg-surface-canvas pt-1"
            >
              {!atEnd && (
                <View className="absolute -top-14 right-4">
                  <IconButton
                    icon={ArrowDown}
                    label={words.newest}
                    onPress={() => list.current?.scrollToEnd({ animated: true })}
                    className="bg-surface-raised shadow-[0_2px_14px_rgba(0,0,0,0.16)]"
                  />
                </View>
              )}
              {chat.canWrite && chat.needsSetup && <SetupBot />}
              {writable && (
                <Composer
                  ref={composer}
                  runtime={chat.code && !run && <RuntimeButton id={id} />}
                  autoFocus={compose}
                  chatId={`${server ?? ''}/${id}`}
                  hint={
                    { bot: words.to(chat.title), group: words.toGroup, task: words.toTask }[
                      chat.kind
                    ]
                  }
                  members={chat.kind === 'group' ? chat.members : []}
                  reply={reply}
                  busy={task && runs.length > 0}
                  onAdd={() => setAdding(true)}
                  onClearReply={() => setReply(undefined)}
                  onSend={(message) => {
                    data.send({ ...message, reply })
                    setReply(undefined)
                    list.current?.scrollToEnd({ animated: true })
                  }}
                  onSteer={steered}
                />
              )}
              {!chat.canWrite && (
                <T className="px-8 py-3 text-center text-[15px] text-tertiary">{words.readOnly}</T>
              )}
            </View>
          </KeyboardStickyView>
          <AddSheet
            open={adding}
            agentId={chat.kind === 'group' ? undefined : (chat.botId ?? id)}
            onFiles={(files) => composer.current?.attach(files)}
            onMention={chat.kind === 'group' ? () => composer.current?.mention() : undefined}
            onClose={() => setAdding(false)}
          />
          <HoldSheet
            chatId={id}
            post={held}
            onReply={answers}
            onRetry={data.retry}
            onDiscard={data.discard}
            onClose={() => setHeld(undefined)}
          />
          <ChatDetails
            chat={chat}
            data={data}
            asked={asked}
            looking={looking}
            setLooking={setLooking}
            steered={steered}
          />
        </>
      )}
      {!home && dock && <ChatDock />}
    </View>
  )
}

const Gap = () => <View className="h-2.5" />
