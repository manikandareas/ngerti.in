import { useIsFocused, useRouter } from 'expo-router'
import {
  AlertCircle,
  CalendarDays,
  CircleDashed,
  CircleHelp,
  GitPullRequest,
  Inbox,
  ListChecks,
  Search,
  X,
} from 'lucide-react-native'
import { useState } from 'react'
import { FlatList, ScrollView, View } from 'react-native'

import { useConversations } from '../../api/hooks'
import { copy } from '../../copy'
import { ago, clock } from '../../copy/time'
import { TabHeader } from '../../kit/bars'
import { IconButton } from '../../kit/buttons'
import { Face } from '../../kit/face'
import { Icon } from '../../kit/icon'
import { useInsets } from '../../kit/insets'
import { Press } from '../../kit/press'
import { usePull } from '../../kit/pull'
import { Heading, Row } from '../../kit/rows'
import { SearchField } from '../../kit/search-field'
import { Segmented } from '../../kit/segmented'
import { Empty, Failed, LoadingRows } from '../../kit/state'
import { T } from '../../kit/text'
import { useNow } from '../../kit/use-now'
import { chatWith, isFlowTask, isInterrupted, isRunning } from '../chat/bots'
import { titleOf } from '../deck/title'
import { useDecisions } from '../deck/use-decisions'
import { nowRows } from '../office/now'
import { Profile, WorkspaceMenu } from '../shell/workspace'

import { BoardView } from './board-view'
import { GoalsView } from './goals-view'
import { useToday } from './routines'
import { Today } from './today'

export type WorkView = 'today' | 'board' | 'goals' | 'routines'

export function Work({ first = 'today' }: { first?: WorkView }) {
  const [view, setView] = useState(first)
  const words = copy().work

  return (
    <View className="flex-1 bg-surface-canvas">
      <TabHeader title={words.title} left={<WorkspaceMenu />}>
        <Profile />
      </TabHeader>
      <Segmented<WorkView>
        label={words.view}
        options={[
          ['today', words.views.today],
          ['board', words.views.board],
          ['goals', words.views.goals],
          ['routines', copy().mobile.routines],
        ]}
        value={view}
        onChange={setView}
      />
      {view === 'board' ? (
        <BoardView />
      ) : view === 'goals' ? (
        <GoalsView />
      ) : view === 'routines' ? (
        <Today />
      ) : (
        <Overview onRoutines={() => setView('routines')} />
      )}
    </View>
  )
}

function Overview({ onRoutines }: { onRoutines: () => void }) {
  const { tabs } = useInsets()
  const router = useRouter()
  const { waiting } = useDecisions()
  const { coming: scheduled } = useToday()
  const coming = scheduled.filter((r) => !r.paused)
  const focused = useIsFocused()
  const { data, refetch, isError } = useConversations({ enabled: focused })
  const pull = usePull(refetch)
  const now = useNow(60_000, focused)
  const [filter, setFilter] = useState<'allWork' | 'attention' | 'running' | 'results'>('allWork')
  const only = filter === 'attention'
  const [query, setQuery] = useState<string>()
  const words = copy().mobile
  const inbox = waiting.length
    ? `${words.inbox}, ${words.waitingCount(waiting.length)}`
    : words.inbox
  const matches = (text: string) =>
    !query || text.toLowerCase().includes(query.trim().toLowerCase())
  const asked = new Set(waiting.map((d) => d.sessionId))
  const tasks = nowRows(data ?? [], [], now, Infinity).sort(
    (a, b) => Number(a.kind === 'run') - Number(b.kind === 'run'),
  )
  const list = [
    ...(filter === 'allWork' || only ? waiting : []).map((d) => ({
      key: d.key,
      at: d.askedAt,
      title: titleOf(d),
      note: [copy().chat.needsDecision, d.bot.name].filter(Boolean).join(' · '),
      icon: CircleHelp,
      tone: 'text-status-warning',
      onPress: () => router.push({ pathname: '/deck', params: { key: d.key } }),
    })),
    ...tasks.flatMap((t) => {
      if (t.kind === 'routine' || asked.has(t.sessionId) || (only && t.kind === 'run')) return []
      if (
        (filter === 'running' && t.kind !== 'run') ||
        (filter === 'results' && t.kind !== 'review')
      )
        return []
      const status = {
        review: { icon: GitPullRequest, tone: 'text-status-success', label: words.ready },
        failed: {
          icon: AlertCircle,
          tone: 'text-status-warning',
          label: copy().code.states.failed,
        },
        run: { icon: CircleDashed, tone: 'text-secondary', label: t.kind === 'run' ? t.note : '' },
      }[t.kind]

      return [
        {
          key: t.key,
          at: t.kind === 'run' ? t.startedAt : t.at,
          title: t.title,
          icon: status.icon,
          tone: status.tone,
          note: [status.label, t.bot].filter(Boolean).join(' · '),
          onPress: () =>
            router.push(
              t.kind === 'review'
                ? `/review/${t.sessionId}`
                : `/chat/${chatWith(t.sessionId, data ?? [])}`,
            ),
        },
      ]
    }),
    ...(data ?? []).flatMap((row) => {
      const id = row.sessionId

      if (
        row.archivedAt ||
        !isFlowTask(row) ||
        isRunning(row) ||
        asked.has(id) ||
        filter === 'running'
      )
        return []
      const failed = isInterrupted(row)

      if (
        (only && !failed && (row.activitySeq ?? 0) <= (row.readSeq ?? 0)) ||
        (filter === 'results' && (failed || !row.lastMessage?.text))
      )
        return []

      return [
        {
          key: `flow:${id}`,
          title: row.title || row.firstMessage,
          at: Date.parse(row.lastActiveAt),
          icon: failed ? AlertCircle : ListChecks,
          tone: failed ? 'text-status-warning' : 'text-secondary',
          note: failed ? words.failed : row.lastMessage?.text || words.history,
          onPress: () => router.push(`/chat/${id}`),
        },
      ]
    }),
  ].filter((t) => matches(`${t.title} ${t.note}`))

  return (
    <View className="flex-1" style={{ paddingBottom: tabs }}>
      <View className="mx-4 mt-4 flex-row items-center">
        <T className="flex-1 text-[20px] font-semibold">
          {filter === 'allWork' ? words.allTasks : words[filter]}
        </T>
        <View>
          <IconButton icon={Inbox} label={inbox} onPress={() => router.push('/deck')} />
          {!!waiting.length && (
            <View
              pointerEvents="none"
              className="absolute right-1.5 top-1.5 size-2.5 rounded-full border-2 border-surface-canvas bg-accent-primary"
            />
          )}
        </View>
        <IconButton
          icon={query === undefined ? Search : X}
          label={query === undefined ? copy().search.title : copy().common.close}
          onPress={() => setQuery(query === undefined ? '' : undefined)}
        />
      </View>
      <View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="gap-2 px-4 py-1"
        >
          {(['allWork', 'attention', 'running', 'results'] as const).map((k) => (
            <Press
              key={k}
              onPress={() => setFilter(k)}
              accessibilityState={{ selected: filter === k }}
              className={
                filter === k
                  ? 'min-h-10 justify-center rounded-full bg-state-selected px-3'
                  : 'min-h-10 justify-center rounded-full bg-surface-sunken px-3'
              }
            >
              <T
                className={
                  filter === k
                    ? 'text-[14px] font-semibold text-link'
                    : 'text-[14px] text-secondary'
                }
              >
                {words[k]}
              </T>
            </Press>
          ))}
        </ScrollView>
      </View>
      {query !== undefined && (
        <SearchField label={copy().search.tasks} value={query} onChange={setQuery} autoFocus />
      )}
      <FlatList
        data={list}
        {...pull}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(t) => t.key}

        renderItem={({ item: t }) => (
          <Row
            title={t.title}
            note={t.note}
            noteClass={t.tone}
            lead={<Icon of={t.icon} className={t.tone} size={20} />}
            end={
              t.at ? <T className="self-start text-[13px] text-tertiary">{ago(t.at, now)}</T> : null
            }
            onPress={t.onPress}
          />
        )}
        ListEmptyComponent={
          !data ? (
            isError ? (
              <Failed onRetry={() => void refetch()} />
            ) : (
              <LoadingRows rows={3} />
            )
          ) : (
            <Empty>{query || filter !== 'allWork' ? words.noResult : words.noWork}</Empty>
          )
        }
        ListFooterComponent={
          !query && filter === 'allWork' && coming.length ? (
            <>
              <Heading
                end={
                  <Press onPress={onRoutines} hitSlop={10}>
                    <T className="text-[15px] text-link">{words.allRoutines}</T>
                  </Press>
                }
              >
                {words.next}
              </Heading>
              {coming.slice(0, 2).map((r) => (
                <Row
                  key={r.routineId}
                  lead={
                    r.bot ? (
                      <Face of={r.bot.face} size={36} />
                    ) : (
                      <Icon of={CalendarDays} size={20} />
                    )
                  }
                  title={r.title}
                  note={[r.paused ? copy().work.paused : r.at && clock(r.at), r.bot?.name]
                    .filter(Boolean)
                    .join(' · ')}
                  onPress={onRoutines}
                />
              ))}
            </>
          ) : undefined
        }
      />
    </View>
  )
}
