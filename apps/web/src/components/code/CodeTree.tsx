import { FileTree, useFileTree } from '@pierre/trees/react'
import { useImperativeHandle, useLayoutEffect, useMemo, useRef } from 'react'

import { useStableCallback } from '../../hooks/useStableCallback'
import { useTheme } from '../../hooks/useTheme'

import type { GitStatusEntry } from '@pierre/trees'
import type { Ref } from 'react'

type Props = {
  label: string
  paths: string[]
  status: GitStatusEntry[]
  selected?: string
  expanded: string[]
  onExpanded: (paths: string[]) => void
  onOpen: (path: string, keep: boolean) => void
  onFolder?: (path: string) => void
  focusTree?: Ref<() => void>
  compactPaths?: boolean
}

export function CodeTree({
  label,
  paths,
  status,
  selected,
  expanded,
  onExpanded,
  onOpen,
  onFolder,
  focusTree,
  compactPaths,
}: Props) {
  const { resolved } = useTheme()
  const syncing = useRef(false)
  const keep = useRef(false)
  const select = useStableCallback((selection: readonly string[]) => {
    if (syncing.current) return
    const path = selection.at(-1)

    if (!path) return
    if (path.endsWith('/')) onFolder?.(path.slice(0, -1))
    else onOpen(path, keep.current)
  })
  const { model } = useFileTree({
    paths: [],
    initialExpansion: 'closed',
    density: 'compact',
    flattenEmptyDirectories: compactPaths,
    icons: { set: 'complete', colored: true },
    search: false,
    onSelectionChange: select,
  })
  const pathsKey = useMemo(() => paths.join('\0'), [paths])
  const openKey = useMemo(() => expanded.join('\0'), [expanded])
  const folders = useMemo(() => paths.filter((path) => path.endsWith('/')), [paths])
  const lastPaths = useRef('')
  const syncTree = useStableCallback(() => {
    syncing.current = true
    try {
      if (lastPaths.current !== pathsKey) {
        lastPaths.current = pathsKey
        model.resetPaths(paths, { initialExpandedPaths: expanded })
      } else {
        const open = new Set(expanded)

        for (const path of folders) {
          const item = model.getItem(path)

          if (item && 'expand' in item && item.isExpanded() !== open.has(path)) item.toggle()
        }
      }
      if (selected && model.getItem(selected) && !model.getSelectedPaths().includes(selected)) {
        for (const previous of model.getSelectedPaths()) model.getItem(previous)?.deselect()
        model.getItem(selected)?.select()
        model.scrollToPath(selected, { focus: false, offset: 'nearest' })
      }
    } finally {
      syncing.current = false
    }
  })

  useLayoutEffect(syncTree, [syncTree, pathsKey, openKey, selected])
  useLayoutEffect(() => model.setGitStatus(status), [model, status, pathsKey])
  const changed = useStableCallback(() => {
    if (syncing.current) return
    const open = new Set(expanded)
    let dirty = false

    for (const path of folders) {
      const item = model.getItem(path)

      if (!item || !('isExpanded' in item) || item.isExpanded() === open.has(path)) continue
      if (item.isExpanded()) open.add(path)
      else open.delete(path)
      dirty = true
    }
    if (dirty) onExpanded([...open])
  })

  useLayoutEffect(() => model.subscribe(changed), [model, changed])
  useImperativeHandle(focusTree, () => () => model.focusFirstItem(), [model])

  return (
    <FileTree
      aria-label={label}
      className="code-tree min-h-0 min-w-0 flex-1 overflow-hidden"
      style={{ colorScheme: resolved }}
      model={model}
      onPointerMoveCapture={(event) => {
        const row = event.nativeEvent
          .composedPath()
          .find(
            (node): node is HTMLElement =>
              node instanceof HTMLElement && Boolean(node.dataset.itemPath),
          )

        if (row?.dataset.itemPath && row.title !== row.dataset.itemPath)
          row.title = row.dataset.itemPath
      }}
      onKeyDownCapture={(event) => {
        keep.current = event.key === 'Enter'
        if (event.key === 'Enter') {
          const path = model.getFocusedPath()

          if (path && !path.endsWith('/')) {
            event.preventDefault()
            event.stopPropagation()
            onOpen(path, true)
          }
        }
      }}
      onClickCapture={(event) => {
        keep.current = event.detail > 1 || event.shiftKey || event.metaKey || event.ctrlKey
        const path = model.getSelectedPaths().at(-1)

        if (!path || path.endsWith('/')) return
        if (
          event.nativeEvent
            .composedPath()
            .some((node) => node instanceof HTMLElement && node.dataset.itemPath === path)
        )
          onOpen(path, keep.current)
      }}
    />
  )
}
