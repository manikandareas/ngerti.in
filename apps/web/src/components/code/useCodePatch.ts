import { useQuery } from '@tanstack/react-query'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { atlasErrorInfo } from '../../../host/atlas/error'
import { readAccountStorage, writeAccountStorage } from '../../app/accountStorage'
import { t } from '../../i18n'
import { workspaceBindingQueryKey, workspacePatch } from '../../lib/projectWorkspace'

import { pairLines, patchLines } from './patchLines'

import type { PatchRow } from './patchLines'
import type { DiffSelection, PatchOptions, WorkspaceBinding } from '../../lib/projectWorkspace'

export const patchControl =
  'rounded-md px-2 py-1 text-xs hover:bg-state-hover aria-pressed:bg-state-selected disabled:opacity-50'

export type Side = 'old' | 'next'
type Draft = {
  side: Side
  from: number
  to: number
  revision: string
  text: string
  options: PatchOptions
}
export type PatchProps = {
  teamId: string
  sessionId: string
  binding: WorkspaceBinding
  active: boolean
  selection: DiffSelection
  initialHunk?: number
  onHunk?: (value: number) => void
  onOpenFile?: (path: string, line?: number) => void
  onQuote?: (text: string) => void
  onClose: () => void
  focus?: { line: number; query: string; nonce: number }
}
function draftAt(key: string): Draft | undefined {
  try {
    const draft = JSON.parse(readAccountStorage(key) ?? 'null') as Draft | null

    if (
      draft &&
      typeof draft.text === 'string' &&
      /^[0-9a-f]{40,64}$/.test(draft.revision) &&
      (draft.side === 'old' || draft.side === 'next') &&
      Number.isSafeInteger(draft.from) &&
      Number.isSafeInteger(draft.to) &&
      draft.from > 0 &&
      draft.to > 0 &&
      ['3', '12', '40', '100'].includes(draft.options.context ?? '3')
    )
      return draft
  } catch {
    /* Ignore an incomplete local draft. */
  }
}
export function useCodePatch({
  binding,
  teamId,
  sessionId,
  selection,
  initialHunk,
  onHunk,
  active,
  onQuote,
  focus,
}: PatchProps) {
  const base = workspaceBindingQueryKey(teamId, sessionId, binding)
  const storage = `ngertiin.codeReview.v1.${JSON.stringify([
    ...base,
    selection.repository,
    selection.mode,
    selection.commit,
    selection.runId,
    selection.baseRef,
    selection.path,
  ])}`
  const [draft, setDraft] = useState(() => draftAt(storage))
  const [options, setOptions] = useState<PatchOptions>(() => draft?.options ?? { context: '3' })
  const [split, setSplit] = useState(false)
  const [wrap, setWrap] = useState(false)
  const [headers, setHeaders] = useState(false)
  const [search, setSearch] = useState(focus?.query ?? '')
  const [quote, setQuote] = useState('')
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const [point, setPoint] = useState<number>()
  const [page, setPage] = useState(0)
  const viewer = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const stale = useRef(false)
  const selectionId = JSON.stringify(selection)

  useLayoutEffect(() => {
    stale.current = !active

    return () => {
      stale.current = true
    }
  }, [active, selectionId])
  const path = [selection.repository === '.' ? undefined : selection.repository, selection.path]
    .filter(Boolean)
    .join('/')
  const query = useQuery({
    queryKey: [...base, 'patch', selection, options],
    queryFn: ({ signal }) =>
      workspacePatch(teamId, sessionId, { ...selection, ...options }, signal),
    retry: false,
    enabled: active,
    refetchInterval: ['run', 'commit'].includes(selection.mode) ? false : 12_000,
  })
  const { lines, hunks } = useMemo(() => patchLines(query.data?.patch ?? ''), [query.data?.patch])
  const rows = useMemo<PatchRow[]>(() => {
    // Keep the original line indices for navigation, quoting, and cross-file search.
    const visible =
      headers || !hunks.length || search
        ? lines
        : lines.filter(
            (line) =>
              line.index >= hunks[0] || !/^(diff --git |index |--- |\+\+\+ )/.test(line.text),
          )

    return split ? pairLines(visible) : visible.map((both) => ({ both }))
  }, [split, lines, hunks, headers, search])
  const matches = useMemo(
    () =>
      search
        ? lines
            .filter((line) => line.text.toLowerCase().includes(search.toLowerCase()))
            .map((line) => line.index)
        : [],
    [lines, search],
  )
  const limit = 600
  const reveal = useCallback(
    (index: number) => {
      const position = rows.findIndex(
        (row) =>
          row.both?.index === index || row.left?.index === index || row.right?.index === index,
      )

      if (position < 0) return
      setPoint(index)
      setPage(Math.floor(position / limit))
      const hunk = hunks.filter((value) => value <= index).length

      if (hunk) onHunk?.(hunk)
      requestAnimationFrame(() =>
        viewer.current
          ?.querySelector(`[data-patch-line="${String(index)}"]`)
          ?.scrollIntoView({ block: 'center' }),
      )
    },
    [rows, hunks, onHunk, setPoint, setPage],
  )
  const opened = useRef<number | undefined>(undefined)

  useLayoutEffect(() => {
    if (!active || !query.data || opened.current === (focus?.nonce ?? 0)) return
    const frame = requestAnimationFrame(() => {
      opened.current = focus?.nonce ?? 0
      if (focus) {
        setSearch(focus.query)
        reveal(focus.line)
      } else if (initialHunk && hunks[initialHunk - 1] !== undefined) reveal(hunks[initialHunk - 1])
      else root.current?.scrollIntoView({ block: 'nearest' })
    })

    return () => cancelAnimationFrame(frame)
  }, [active, focus, query.data, initialHunk, hunks, reveal])
  const navigate = (targets: number[], direction: number) => {
    if (!targets.length) return
    const index =
      direction > 0
        ? targets.find((n) => point === undefined || n > point)
        : targets.findLast((n) => point === undefined || n < point)

    reveal(index ?? (direction > 0 ? targets[0] : targets[targets.length - 1]))
  }
  const update = (value?: Draft) => {
    setError('')
    setDraft(value)
    writeAccountStorage(storage, JSON.stringify(value ?? null))
  }
  const outdated = draft && query.data && draft.revision !== query.data.revision
  const select = (side: Side, value: number, range: boolean) => {
    if (!query.data || checking) return
    const from = range && draft?.side === side && !outdated ? draft.from : value

    update({
      revision: query.data.revision,
      options,
      side,
      from,
      to: value,
      text: draft?.text ?? '',
    })
  }
  const attach = async () => {
    if (!onQuote || !draft?.text.trim() || checking || outdated) return
    setChecking(true)
    setError('')
    try {
      const latest = await workspacePatch(teamId, sessionId, { ...selection, ...draft.options })

      if (stale.current) return
      if (latest.revision !== draft.revision) {
        void query.refetch()
        setError(t('The patch changed. Pick the lines again.'))

        return
      }
      const source = selection.runId
        ? `turn ${selection.runId}`
        : selection.commit
          ? `commit ${selection.commit}`
          : selection.baseRef
            ? `base ${selection.baseRef}`
            : selection.mode
      const side = draft.side === 'old' ? 'before' : 'after'
      const first = Math.min(draft.from, draft.to)
      const last = Math.max(draft.from, draft.to)
      const range = first === last ? String(first) : `${String(first)}-${String(last)}`

      onQuote(
        `${path}:${range} (${side}, ${source}, patch ${draft.revision.slice(0, 12)})\n${draft.text.trim()}`,
      )
      update()
    } catch (reason) {
      setError(atlasErrorInfo(reason).message)
    } finally {
      setChecking(false)
    }
  }

  return {
    path,
    draft,
    options,
    setOptions,
    split,
    setSplit,
    wrap,
    setWrap,
    search,
    setSearch,
    headers,
    setHeaders,
    quote,
    setQuote,
    error,
    checking,
    point,
    page,
    setPage,
    viewer,
    root,
    query,
    lines,
    hunks,
    rows,
    matches,
    limit,
    navigate,
    update,
    outdated,
    select,
    attach,
  }
}
