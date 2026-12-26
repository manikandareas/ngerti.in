import { useRouter } from 'expo-router'
import {
  AlertCircle,
  CalendarDays,
  CircleDashed,
  CircleHelp,
  GitPullRequest,
  ListFilter,
  Plus,
  Search,
  X,
} from 'lucide-react-native'
import { useState } from 'react'
import { FlatList, View } from 'react-native'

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
import { chatWith } from '../chat/bots'
import { titleOf } from '../deck/title'
import { useDecisions } from '../deck/use-decisions'
import { nowRows } from '../office/now'
import { Profile, WorkspaceMenu } from '../shell/workspace'
import { newTask } from '../talk/new-task'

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
  const { coming } = useToday()
  const { data, refetch, isError } = useConversations()
  const pull = usePull(refetch)
  const now = useNow(60_000)
  const [only, setOnly] = useState(false)
  const [query, setQuery] = useState<string>()
  const words = copy().mobile
  const matches = (text: string) =>
    !query || text.toLowerCase().includes(query.trim().toLowerCase())
  const asked = new Set(waiting.map((d) => d.sessionId))
  const tasks = nowRows(data ?? [], [], now, Infinity).sort(
    (a, b) => Number(a.kind === 'run') - Number(b.kind === 'run'),
  )
  const list = [
    ...waiting.map((d) => ({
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
  ].filter((t) => matches(`${t.title} ${t.note}`))

  return (
    <View className="flex-1" style={{ paddingBottom: tabs }}>
      <View className="mx-4 mt-4 flex-row items-center">
        <T className="flex-1 text-[20px] font-semibold">
          {only ? words.attention : words.allTasks}
        </T>
        <IconButton
          icon={query === undefined ? Search : X}
          label={query === undefined ? copy().search.title : copy().common.close}
          onPress={() => setQuery(query === undefined ? '' : undefined)}
        />
        <IconButton
          icon={ListFilter}
          label={words.attention}
          accessibilityState={{ selected: only }}
          className={only ? 'bg-state-selected' : ''}
          onPress={() => setOnly(!only)}
        />
      </View>
      {query !== undefined && (
        <SearchField label={copy().search.tasks} value={query} onChange={setQuery} autoFocus />
      )}
      <FlatList
        data={list}
        {...pull}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(t) => t.key}
        ListHeaderComponent={list.length ? <Heading>{words.recentWork}</Heading> : undefined}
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
            <Empty>{query ? copy().search.none : words.noWork}</Empty>
          )
        }
        ListFooterComponent={
          !query && !only && coming.length ? (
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
      <Press
        className="mx-4 my-2 min-h-12 flex-row items-center justify-between rounded-full bg-surface-sunken px-5"
        onPress={() => newTask.write()}
      >
        <T className="text-secondary">{words.quick}</T>
        <Icon of={Plus} />
      </Press>
    </View>
  )
}
