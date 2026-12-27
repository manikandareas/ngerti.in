import { FlashList } from '@shopify/flash-list'
import { useIsFocused, useRouter } from 'expo-router'
import { Archive, Plus, Search } from 'lucide-react-native'
import { useMemo, useState } from 'react'
import { View } from 'react-native'

import { useConversations } from '../../api/hooks'
import { copy } from '../../copy'
import { ago } from '../../copy/time'
import { TabHeader } from '../../kit/bars'
import { IconButton } from '../../kit/buttons'
import { Face, Faces } from '../../kit/face'
import { useInsets } from '../../kit/insets'
import { usePull } from '../../kit/pull'
import { Heading, Row } from '../../kit/rows'
import { SearchField } from '../../kit/search-field'
import { Empty, Failed, LoadingRows } from '../../kit/state'
import { SwipeRow } from '../../kit/swipe-row'
import { T } from '../../kit/text'
import { useNow } from '../../kit/use-now'
import { titleOf } from '../deck/title'
import { useDecisions } from '../deck/use-decisions'
import { StartSheet } from '../shell/start-sheet'
import { ChatDock } from '../shell/tab-bar'
import { WorkspaceMenu } from '../shell/workspace'

import { activityOf } from './activity'
import { threads } from './threads'
import { useArchive } from './use-archive'

import type { Thread } from './threads'

export function Chats() {
  const router = useRouter()
  const [start, setStart] = useState(false)
  const [visible, setVisible] = useState<Set<string>>(() => new Set())
  const [query, setQuery] = useState('')
  const focused = useIsFocused()
  const { clear } = useInsets()
  const conversations = useConversations({ enabled: focused })
  const { waiting } = useDecisions()
  const { hidden, archive } = useArchive()
  const now = useNow(60_000, focused)
  const listState = useMemo(() => ({ now, focused, visible }), [now, focused, visible])
  const pull = usePull(conversations.refetch)
  const words = copy().chats
  const list = useMemo(
    () =>
      conversations.data &&
      threads(conversations.data, new Set(waiting.map(({ sessionId }) => sessionId))).filter(
        ({ id }) => !hidden.has(id),
      ),
    [conversations.data, waiting, hidden],
  )
  const filtered = useMemo(() => {
    const search = query.trim().toLowerCase()

    return search
      ? list?.filter((row) => [row.title, row.last?.text].join(' ').toLowerCase().includes(search))
      : list
  }, [list, query])
  /** What the Bot or the group waits for, in its own words. */
  const asked = ({ id, bot }: Thread) => {
    const first = waiting.find(({ sessionId }) => sessionId === id || sessionId === bot?.sessionId)

    return first ? titleOf(first) : ''
  }

  return (
    <View className="flex-1 bg-surface-canvas">
      <TabHeader title={words.title} left={<WorkspaceMenu />}>
        <IconButton
          icon={Search}
          label={copy().search.title}
          onPress={() => router.push('/search')}
        />
        <IconButton icon={Plus} label={copy().mobile.start} onPress={() => setStart(true)} />
      </TabHeader>
      <SearchField value={query} onChange={setQuery} label={copy().mobile.findChat} />
      <StartSheet open={start} onClose={() => setStart(false)} />
      {filtered ? (
        <FlashList
          data={filtered}
          onViewableItemsChanged={({ viewableItems }) => {
            const ids = viewableItems.map(({ item }) => item.id)

            setVisible((old) =>
              old.size === ids.length && ids.every((id) => old.has(id)) ? old : new Set(ids),
            )
          }}
          extraData={listState}
          ListHeaderComponent={
            filtered.length && !query ? <Heading>{copy().mobile.recent}</Heading> : undefined
          }
          keyExtractor={({ id }) => id}
          contentContainerStyle={{ paddingBottom: clear }}
          {...pull}
          ListEmptyComponent={<Empty>{query ? copy().search.none : words.empty}</Empty>}
          renderItem={({ item }) => {
            const row = (
              <ThreadRow
                thread={item}
                asked={item.state === 'asks' ? asked(item) : ''}
                now={now}
                moving={focused && visible.has(item.id)}
                onOpen={() => router.push(`/chat/${item.id}`)}
              />
            )

            return item.canArchive ? (
              <SwipeRow
                key={item.id}
                action={words.archive}
                icon={Archive}
                onAction={() => archive(item)}
              >
                {row}
              </SwipeRow>
            ) : (
              row
            )
          }}
        />
      ) : conversations.isError ? (
        <Failed onRetry={() => void conversations.refetch()} />
      ) : (
        <LoadingRows rows={5} />
      )}
      <ChatDock />
    </View>
  )
}

function ThreadRow({
  thread,
  asked,
  now,
  moving,
  onOpen,
}: {
  thread: Thread
  asked: string
  now: number
  moving: boolean
  onOpen: () => void
}) {
  const { title, group, faces, bot, state, last, at, unread } = thread
  const words = copy().chats
  const said = last && (last.text || words.file)
  const from = last?.from === 'me' ? words.you : last?.from
  const note =
    state === 'asks'
      ? words.waitsForYou(asked)
      : state === 'working' && bot
        ? activityOf(bot)
        : from
          ? `${from}: ${said}`
          : said
  const time = ago(at, now)

  return (
    <Row
      lead={
        group ? (
          <Faces of={faces} size={56} />
        ) : (
          <Face
            of={faces[0]}
            size={56}
            state={moving && state === 'working' ? 'working' : 'still'}
          />
        )
      }
      title={<T className="font-semibold">{title}</T>}
      lines={1}
      note={note}
      noteClass={
        state === 'asks'
          ? 'text-status-attention'
          : unread
            ? 'text-primary font-medium'
            : 'text-tertiary'
      }
      label={[title, note, time, unread && words.unread].filter(Boolean).join(', ')}
      end={
        <View className="items-end gap-2 self-start pt-1">
          <T maxFontSizeMultiplier={1.4} className="text-[12px] tabular-nums text-tertiary">
            {time}
          </T>
          <View className={`size-2.5 rounded-full ${unread ? 'bg-accent-primary' : ''}`} />
        </View>
      }
      onPress={onOpen}
    />
  )
}
