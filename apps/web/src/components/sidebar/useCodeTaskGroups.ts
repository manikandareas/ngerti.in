import { useLayoutEffect, useEffect, useRef, useState } from 'react'

import { useCodePreferences } from '../../app/workspace/code/codePreferences'
import { taskMentionTargets } from '../../app/workspace/code/taskDrop'
import { setWorkMode, useWorkMode, finishOpening } from '../../app/workspace/code/workMode'
import { t } from '../../i18n'
import { useProjectRegistry } from '../../lib/projectRegistry'
import { sameSidebarDrafts, sidebarDrafts, subscribeComposerDrafts } from '../agent/panel/composerDrafts'
import { useComputerLabel } from '../code/useComputerLabel'

import { codeShelf } from './codeShelf'
import { triage } from './codeTriage'
import { useChatNavKeys } from './use-chat-nav-keys'
import { useCodeTaskDetails } from './useCodeTaskDetails'
import { useSidebarRowDrag } from './useSidebarRowDrag'
import { useTaskClock } from './useTaskClock'
import { useTaskReflow } from './useTaskReflow'

import type { Item, ItemMenuRequest } from './types'
import type { AgentConversation } from '../../api'
import type { organizeProjectTask } from '../../lib/projectRegistry'

export type CodeSidebarProps = {
  teamId: string
  paneId: string
  items: Item[]
  sessions: AgentConversation[]
  select: (key: string) => void
  menu: (request: ItemMenuRequest) => void
  search?: () => void
  create: () => void
  live: boolean
  sessionId: string | null
}
export function useCodeTaskGroups(input: CodeSidebarProps) {
  const { teamId, paneId, items, sessions, sessionId, live, select } = input
  const preferences = useCodePreferences()
  const details = useCodeTaskDetails(teamId)
  const listRef = useRef<HTMLElement>(null)
  const [query, setQuery] = useState('')
  const [drafts, setDrafts] = useState(() => sidebarDrafts(teamId))

  useEffect(() => {
    const sync = () => {
      const next = sidebarDrafts(teamId)

      setDrafts((prev) => (sameSidebarDrafts(prev, next) ? prev : next))
    }

    return subscribeComposerDrafts(sync)
  }, [teamId])
  const term = query.trim().toLocaleLowerCase()
  const lastReveal = useRef<string | null>(null)
  const now = useTaskClock(items, live)
  const computerLabel = useComputerLabel(teamId)
  const state = useWorkMode(teamId, paneId)
  const { data: projects = [], isError } = useProjectRegistry(teamId)
  const [selection, setSelection] = useState<string[]>([])
  const [anchor, setAnchor] = useState<string>()
  const [busy, setBusy] = useState(false)
  const patch = (value: Parameters<typeof setWorkMode>[2]) => setWorkMode(teamId, paneId, value)
  const byId = new Map(projects.map((project) => [project.id, project]))
  const byKey = new Map(sessions.map((row) => [`agent-session:${row.sessionId}`, row]))
  const filter = (state.filter && byId.get(state.filter)) || undefined
  const parents = new Set(
    items
      .filter((item) => item.taskState === 'working')
      .map((item) => byKey.get(item.key)?.parentSessionId),
  )
  const shelfFor = (item: Item) =>
    codeShelf(item, now, byKey.get(item.key), parents.has(item.key.slice('agent-session:'.length)))
  const counts = new Map<string, number>()

  for (const item of items)
    if (item.projectId && shelfFor(item) !== 'Settled')
      counts.set(item.projectId, (counts.get(item.projectId) ?? 0) + 1)
  const rows = items.filter((item) => {
    if (filter && item.projectId !== filter.id) return false
    if (!term) return true
    const task = byKey.get(item.key)

    return [
      item.label,
      item.preview,
      item.projectId && byId.get(item.projectId)?.name,
      details(task)?.branch,
    ].some((value) => value?.toLocaleLowerCase().includes(term))
  })
  const sections = new Map<string, Item[]>()
  const folded = term ? [] : (state.folded ?? ['Settled'])
  const labels: Record<string, string> = {
    Pinned: t('Pinned'),
    Active: t('Active'),
    Working: t('Working'),
    Snoozed: t('Snoozed'),
    Settled: t('Settled'),
    private: t('Shared tasks'),
  }

  for (const name of ['Pinned', 'Active', 'Working', 'Snoozed', 'Settled']) sections.set(name, [])
  if (state.grouped)
    for (const project of projects) {
      if (filter && project.id !== filter.id) continue
      if (!project.archivedAt) sections.set(project.id, [])
    }
  for (const row of rows) {
    const status = shelfFor(row)
    const shelf =
      (state.grouped || preferences.working === 'active') && status === 'Working'
        ? 'Active'
        : status
    const group = state.grouped && shelf === 'Active' ? (row.projectId ?? 'private') : shelf

    if (!sections.has(group)) sections.set(group, [])
    sections.get(group)!.push(row.parentKey ? { ...row, parentKey: undefined } : row)
  }
  const names = [
    'Pinned',
    'Active',
    ...[...sections.keys()].filter((key) => !labels[key] || key === 'private'),
    'Working',
    'Snoozed',
    'Settled',
  ]
  const rank = (row: Item) =>
    row.projectOrganization?.order ?? -(Date.parse(row.lastActiveAt ?? '') || 0)

  for (const group of sections.values())
    group.sort((a, b) => rank(a) - rank(b) || a.key.localeCompare(b.key))
  const order = names.flatMap((name) => (folded.includes(name) ? [] : (sections.get(name) ?? [])))
  const selected = order.filter((item) => selection.includes(item.key))

  useEffect(() => {
    if (!live || !sessionId) return
    const advance = (event: Event) => {
      const detail = (event as CustomEvent).detail

      if (detail.teamId !== teamId || detail.paneId !== paneId || detail.sessionId !== sessionId)
        return
      const index = order.findIndex((item) => item.active)
      const next = order[index + 1] ?? order[0]

      if (next && !next.active) {
        event.preventDefault()
        select(next.key)
      }
    }

    window.addEventListener('ngertiin:advance-task', advance)

    return () => window.removeEventListener('ngertiin:advance-task', advance)
  }, [teamId, paneId, sessionId, order, live, select])
  useChatNavKeys([{ items: order }], () => false, select, live)
  const change = async (targets: Item[], changes: Parameters<typeof organizeProjectTask>[2]) => {
    if (busy) return
    setBusy(true)
    try {
      setSelection(
        await triage(
          teamId,
          targets.map((item) => ({ item, changes })),
        ),
      )
    } finally {
      setBusy(false)
    }
  }

  useTaskReflow(listRef, `${order.map((i) => i.key).join()}|${state.drafts.map((d) => d.id).join()}|${folded.join()}|${Number(selected.length > 0)}|${Number(Boolean(state.grouped))}`)
  const reveal = sessionId ?? state.draftId

  useLayoutEffect(() => {
    if (!live || term || !reveal || lastReveal.current === reveal) return
    const hidden = names.find(
      (name) => folded.includes(name) && sections.get(name)?.some((item) => item.active),
    )

    if (hidden) {
      patch({ folded: folded.filter((name) => name !== hidden) })

      return
    }
    const active = listRef.current?.querySelector<HTMLElement>('[aria-current="page"]')

    if (!active) return
    lastReveal.current = reveal
    active.scrollIntoView?.({ block: 'nearest' })
  })
  useEffect(() => {
    for (const draft of state.drafts) {
      const id = draft.launching

      if (id && byKey.get(`agent-session:${id}`)?.workspace?.projectId)
        finishOpening(teamId, paneId, id, true)
    }
  }, [teamId, paneId, state.drafts, sessions])
  function move(source: Item, group: string, before?: Item) {
    if (source.key === before?.key || !byKey.get(source.key)?.isOwner) return
    if (byId.has(group) && group !== source.projectId) return
    const list = (sections.get(group) ?? []).filter((row) => row.key !== source.key)
    const index = before ? list.findIndex((row) => row.key === before.key) : list.length
    const prev = list[index - 1],
      next = list[index]
    const current = shelfFor(source)

    if (group === 'Working' && source.taskState !== 'working') return
    const changes: Parameters<typeof organizeProjectTask>[2] = {
      order:
        prev && next
          ? (rank(prev) + rank(next)) / 2
          : prev
            ? rank(prev) + 1024
            : next
              ? rank(next) - 1024
              : -Date.now(),
    }

    if (current !== group) {
      changes.pinned = group === 'Pinned'
      if (group !== 'Pinned') {
        changes.snoozedUntil =
          group === 'Snoozed' ? new Date(Date.now() + 86400000).toISOString() : null
        if (group === 'Settled' || source.projectOrganization?.settledAt)
          changes.settled = group === 'Settled'
      }
    }
    void change([source], changes)
  }
  const {
    dragged: dragging,
    ghost,
    onPointerDownCapture,
    onDragStartCapture,
    onClickCapture,
  } = useSidebarRowDrag(rows, {
    attribute: 'data-code-task-key',
    onDrop(source, target, origin) {
      const composer = target?.closest('[data-task-composer]')

      if (composer) {
        taskMentionTargets.get(composer)?.(source.key)

        return
      }
      if (!target || !origin.contains(target)) return
      const section = target.closest<HTMLElement>('[data-code-section]')?.dataset.codeSection
      const before = target.closest<HTMLElement>('[data-code-task-key]')?.dataset.codeTaskKey

      if (section)
        move(
          source,
          section,
          rows.find((row) => row.key === before),
        )
    },
  })

  return {
    input,
    query,
    term,
    setQuery,
    drafts,
    preferences,
    details,
    listRef,
    computerLabel,
    state,
    projects,
    isError,
    selection,
    setSelection,
    anchor,
    setAnchor,
    busy,
    patch,
    byId,
    byKey,
    filter,
    now,
    shelfFor,
    counts,
    rows,
    sections,
    folded,
    labels,
    names,
    order,
    selected,
    change,
    move,
    dragging,
    ghost,
    onPointerDownCapture,
    onDragStartCapture,
    onClickCapture,
  }
}
export type TaskGroups = ReturnType<typeof useCodeTaskGroups>
