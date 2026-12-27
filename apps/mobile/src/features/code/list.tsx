// The Code tab: Tasks ordered by what a person can do about them from a phone.
import { useIsFocused, useRouter } from 'expo-router'
import { ChevronDown, ChevronRight, Search, X, Check, SlidersHorizontal } from 'lucide-react-native'
import { useState } from 'react'
import { FlatList, View } from 'react-native'

import { useConversations, useDevices } from '../../api/hooks'
import { copy } from '../../copy'
import { TabHeader } from '../../kit/bars'
import { IconButton } from '../../kit/buttons'
import { Icon } from '../../kit/icon'
import { useInsets } from '../../kit/insets'
import { Press } from '../../kit/press'
import { usePull } from '../../kit/pull'
import { Row } from '../../kit/rows'
import { SearchField } from '../../kit/search-field'
import { Segmented } from '../../kit/segmented'
import { BottomSheet } from '../../kit/sheet'
import { Empty, Failed, LoadingRows } from '../../kit/state'
import { T } from '../../kit/text'
import { useNow } from '../../kit/use-now'
import { useDecisions } from '../deck/use-decisions'
import { deviceOf } from '../office/rooms'
import { WorkspaceMenu } from '../shell/workspace'

import { useCodeTasks } from './groups'
import { TaskRow } from './task-row'

import type { Task, Tasks } from './groups'

const GROUPS = ['ready', 'running', 'open', 'snoozed', 'done'] as const

type Group = keyof Tasks
type Entry = { group: Group; task?: Task; shelf?: boolean; count: number }

function Cell({
  item,
  children,
  onLayout,
  style,
}: import('react-native').ViewProps & { item: Entry }) {
  return (
    <View style={[style, item.shelf && { marginTop: 'auto' }]} onLayout={onLayout}>
      {children}
    </View>
  )
}

export function CodeTasks() {
  const router = useRouter()
  const focused = useIsFocused()
  const { clear } = useInsets()
  const conversations = useConversations({ enabled: focused })
  const tasks = useCodeTasks()
  const devices = useDevices().data ?? []
  const { waiting } = useDecisions()
  const now = useNow(60_000, focused)
  const pull = usePull(conversations.refetch)
  const words = copy().code
  const labels = copy().mobile
  const [query, setQuery] = useState<string>()
  const [computer, setComputer] = useState('')
  const [project, setProject] = useState('')
  const [filter, setFilter] = useState<'computer' | 'project' | 'all'>()
  const [expanded, setExpanded] = useState<Partial<Record<Group, boolean>>>({})
  const [tab, setTab] = useState<'computer' | 'project'>('computer')
  const headings = {
    ready: labels.attention,
    running: labels.run,
    open: words.open,
    snoozed: words.snoozed,
    done: words.done,
  }
  const search = query?.trim().toLowerCase()
  const computers = new Map(devices.map((d) => [d.deviceId, d.label]))
  const projects = new Map<string, string>()
  const entries: Entry[] = []
  let shelf = true

  const device = (t: Task) =>
    t.conversation.workspace?.computer?.deviceId ?? deviceOf(t.conversation.runtimeId) ?? ''

  for (const group of GROUPS) {
    const rows = tasks?.[group].filter((t) => {
      const id = t.conversation.workspace?.projectId

      if (id && t.project) projects.set(id, t.project)

      return (
        (!project || project === id) &&
        (!computer || computer === device(t)) &&
        (!search ||
          [t.title, t.project, computers.get(device(t)), t.bot?.name]
            .join(' ')
            .toLowerCase()
            .includes(search))
      )
    })

    if (!rows?.length) continue
    entries.push({ group, count: rows.length, shelf: group !== 'ready' && shelf })
    if (group !== 'ready') shelf = false
    if (expanded[group] ?? (group === 'ready' || !!search)) {
      for (const task of rows) entries.push({ task, group, count: 0 })
    }
  }

  // Only the first visible review needs a Git summary.
  const preview =
    focused &&
    entries.find(
      ({ group, task }) =>
        group === 'ready' && task?.state === 'ready' && task.conversation.isOwner,
    )?.task?.id
  const filters = [
    {
      key: 'computer',
      label: labels.allDevices,
      options: computers,
      value: computer,
      change: setComputer,
    },
    {
      key: 'project',
      label: labels.allProjects,
      options: projects,
      value: project,
      change: setProject,
    },
  ] as const

  return (
    <View className="flex-1 bg-surface-canvas">
      <TabHeader title={words.title} left={<WorkspaceMenu />}>
        <IconButton
          icon={query === undefined ? Search : X}
          label={query === undefined ? copy().search.title : copy().common.close}
          className="border border-line-control bg-surface-raised"
          onPress={() => {
            setQuery(query === undefined ? '' : undefined)
            setExpanded({})
          }}
        />
      </TabHeader>
      {query !== undefined && (
        <SearchField
          autoFocus
          value={query}
          label={copy().search.tasks}
          onChange={(value) => {
            setQuery(value)
            setExpanded({})
          }}
        />
      )}
      <View className="mb-1 flex-row items-center gap-2 px-4">
        {filters.map((f) => (
          <Press
            key={f.key}
            onPress={() => setFilter(f.key)}
            hitSlop={4}
            className="min-h-9 min-w-0 shrink flex-row items-center gap-1 rounded-full bg-surface-sunken px-3"
          >
            <T numberOfLines={1} className="shrink text-[14px] font-medium">
              {f.options.get(f.value) ?? f.label}
            </T>
            <Icon of={ChevronDown} size={15} />
          </Press>
        ))}
        <IconButton
          icon={SlidersHorizontal}
          className="ml-auto"
          label={labels.filter}
          onPress={() => {
            setTab('computer')
            setFilter('all')
          }}
        />
      </View>
      {!tasks ? (
        conversations.isError ? (
          <Failed onRetry={() => void conversations.refetch()} />
        ) : (
          <LoadingRows rows={4} />
        )
      ) : (
        <FlatList
          data={entries}
          {...pull}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ flexGrow: 1, paddingBottom: clear }}
          CellRendererComponent={Cell}
          keyExtractor={(row) => row.task?.id ?? `heading-${row.group}`}
          ListEmptyComponent={
            search || project || computer ? (
              <Empty
                action={copy().search.clear}
                onAction={() => {
                  setQuery(undefined)
                  setComputer('')
                  setProject('')
                  setExpanded({})
                }}
              >
                {copy().search.none}
              </Empty>
            ) : (
              <Empty>{words.empty}</Empty>
            )
          }
          renderItem={({ item: { group, task, count } }) => {
            if (task)
              return (
                <TaskRow
                  task={task}
                  preview={task.id === preview}
                  device={computers.get(device(task))}
                  snoozed={group === 'snoozed'}
                  settled={group === 'done'}
                  now={now}
                  onOpen={() => {
                    const decision = waiting.find((d) => d.sessionId === task.id)

                    if (decision) router.push({ pathname: '/deck', params: { key: decision.key } })
                    else router.push(`/chat/${task.id}`)
                  }}
                />
              )
            const shown = expanded[group] ?? (group === 'ready' || !!search)

            return (
              <Press
                accessibilityState={{ expanded: shown }}
                onPress={() => setExpanded({ ...expanded, [group]: !shown })}
                className="mx-4 min-h-12 flex-row items-center gap-2 border-b border-line-control/60"
              >
                <T
                  className={
                    group === 'ready'
                      ? 'flex-1 text-[14px] font-medium text-secondary'
                      : 'flex-1 text-[16px] font-semibold'
                  }
                >
                  {headings[group]}
                </T>
                <T className="text-[14px] tabular-nums text-tertiary">{count}</T>
                <Icon of={shown ? ChevronDown : ChevronRight} size={16} className="text-tertiary" />
              </Press>
            )
          }}
        />
      )}
      <BottomSheet
        menu
        open={!!filter}
        title={filter === 'all' ? labels.codeFilter : labels.filter}
        onClose={() => setFilter(undefined)}
      >
        {filter === 'all' && (
          <Segmented
            label={labels.codeFilter}
            options={[
              ['computer', copy().account.pages.computers[0]],
              ['project', labels.project],
            ]}
            value={tab}
            onChange={setTab}
          />
        )}
        {filters
          .filter((f) => (filter === 'all' ? tab : filter) === f.key)
          .map((f) => (
            <View key={f.key}>
              {Array.from(new Map([['', f.label], ...f.options])).map(([id, title]) => (
                <Row
                  key={id}
                  title={title}
                  end={f.value === id ? <Icon of={Check} className="text-link" /> : null}
                  onPress={() => {
                    f.change(id)
                    setExpanded({})
                    if (filter !== 'all') setFilter(undefined)
                  }}
                />
              ))}
            </View>
          ))}
      </BottomSheet>
    </View>
  )
}
