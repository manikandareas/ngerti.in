// A chat: with one Bot, with several, or inside a Task.
import { useIsFocused, useRouter } from 'expo-router'
import { ArrowDown } from 'lucide-react-native'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'
import { KeyboardStickyView } from 'react-native-keyboard-controller'
import { useReducedMotion } from 'react-native-reanimated'

import { copy } from '../../copy'
import { IconButton } from '../../kit/buttons'
import { Sprite } from '../../kit/face'
import { useInsets } from '../../kit/insets'
import { snack } from '../../kit/snack'
import { Empty, Failed, LoadingRows } from '../../kit/state'
import { T } from '../../kit/text'
import { RuntimeButton } from '../bots/runtime-sheet'
import { useDecisions } from '../deck/use-decisions'
import { ChatDock } from '../shell/tab-bar'

import { AddSheet } from './add-sheet'
import { ChatBar } from './chat-bar'
import { ChatList } from './chat-list'
import { Composer, replyTo } from './composer'
import { draftWork } from './drafts'
import { HoldSheet } from './hold-sheet'
import { TaskMenu } from './linked'
import { ChatDetails } from './run-sheet'
import { SetupBot } from './setup-bot'
import { useDM } from './typing'
import { useChat } from './use-chat'
import { useLinked } from './use-linked'

import type { ComposerHandle } from './composer'
import type { Item } from './items'
import type { Post } from './types'
import type { Work } from './use-linked'
import type { FlashListRef } from '@shopify/flash-list'

type ChatScreenProps = {
  id: string
  home?: boolean
  server?: string
  compose?: boolean
  showRun?: boolean
  origin?: string
}

export function ChatScreen({
  id,
  server,
  origin,
  compose,
  showRun,
  home = false,
}: ChatScreenProps) {
  const focused = useIsFocused()
  const reduced = useReducedMotion()
  const router = useRouter()
  const insets = useInsets()
  const { waiting } = useDecisions()
  const [looking, setLooking] = useState<{ run?: string; post?: Post }>()
  const data = useChat(id, focused, !!looking && !looking.post)
  const { status, chat, posts, runs, queue, markRead } = data
  const list = useRef<FlashListRef<Item>>(null)
  const composer = useRef<ComposerHandle>(null)
  const tall = useRef(0)
  const [reply, setReply] = useState<ReturnType<typeof replyTo>>()
  const draftKey = `${server ?? ''}/${id}`
  const [workReply, setWorkReply] = useState<Pick<Work, 'id' | 'title'> | undefined>(() =>
    draftWork(draftKey),
  )
  const source = data.channel ? id : chat?.kind === 'task' ? origin : undefined
  const linked = useLinked(source, focused && status === 'ready')
  const dm = focused && status === 'ready' && data.channel && chat?.kind === 'bot' && chat.canWrite
  const { sendingUntil, signalSending } = useDM(id, dm, data.owner, chat?.needsSetup)
  const [held, setHeld] = useState<Post>()
  const [adding, setAdding] = useState(false)
  const [atEnd, setAtEnd] = useState(true)
  const words = copy().chat
  const { work } = linked
  const { channel } = data
  const member = chat?.kind === 'bot' ? chat.botId : undefined
  const asked = useMemo(() => {
    const agents = channel ? [id, member] : [id]

    return waiting.flatMap((d) => {
      if (agents.includes(d.sessionId)) return [d]

      return channel &&
        d.request &&
        work.some(
          (w) =>
            w.canAnswer && w.sessionId === d.sessionId && w.questionIds?.includes(d.request!.id),
        )
        ? [{ ...d, originId: id }]
        : []
    })
  }, [waiting, id, member, channel, work])
  const last = posts.at(-1)?.id
  const [run] = runs
  const task = chat?.kind === 'task'
  const recipient = chat?.code && chat.members[0]?.name
  const dock = home || !task
  const bottom = dock ? insets.tabs : insets.bottom
  const [openRun, setOpenRun] = useState(showRun)

  // Consume the link once, even when its run already ended.
  if (openRun && status === 'ready') {
    setOpenRun(false)
    if (run || asked.length) setLooking({ run: run?.sessionId })
  }

  useEffect(() => {
    if (!focused || !last || !atEnd) return
    const timer = setTimeout(markRead, 1000)

    return () => clearTimeout(timer)
  }, [focused, last, atEnd, markRead])

  const onReply = useCallback((post: Post) => {
    setWorkReply(undefined)
    setReply(replyTo(post))
    composer.current?.focus()
  }, [])
  const onSteps = useCallback((post: Post) => setLooking({ post }), [])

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

  return (
    <View className="flex-1 bg-surface-canvas" style={{ paddingTop: insets.top }}>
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
      {source && <TaskMenu feed={linked} origin={source} current={data.channel ? undefined : id} />}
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
          <ChatList
            list={list}
            data={data}
            chat={chat}
            asked={asked}
            linked={linked}
            home={home}
            focused={focused}
            atEnd={atEnd}
            bottom={bottom}
            setAtEnd={setAtEnd}
            dm={dm}
            sending={!!sendingUntil}
            onReply={answers}
            onHold={setHeld}
            onSteps={onSteps}
            onRun={(run) => setLooking({ run })}
            onRevise={
              writable
                ? (w) => {
                    setReply(undefined)
                    setWorkReply({ id: w.id, title: w.title })
                    composer.current?.focus()
                  }
                : undefined
            }
          />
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
                    onPress={() => list.current?.scrollToEnd({ animated: !reduced })}
                    className="bg-surface-raised shadow-[0_2px_14px_rgba(0,0,0,0.16)]"
                  />
                </View>
              )}
              {chat.canWrite && chat.needsSetup && <SetupBot id={id} bot={chat.botId} />}
              {writable && (
                <Composer
                  ref={composer}
                  runtime={chat.code && !run && <RuntimeButton id={id} />}
                  autoFocus={compose}
                  chatId={draftKey}
                  hint={recipient ? words.askBot(recipient) : words.messageHint}
                  members={chat.kind === 'group' ? chat.members : []}
                  reply={
                    workReply ? { author: copy().mobile.linked, text: workReply.title } : reply
                  }
                  work={workReply}
                  busy={task && runs.length > 0}
                  onAdd={() => setAdding(true)}
                  onClearReply={() => {
                    setReply(undefined)
                    setWorkReply(undefined)
                  }}
                  onSend={async (message) => {
                    await data.send({ ...message, reply, workId: workReply?.id })
                    if (dm && !workReply) signalSending(Date.now() + 7000)
                    setWorkReply(undefined)
                    setReply(undefined)
                    list.current?.scrollToEnd({ animated: !reduced })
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
