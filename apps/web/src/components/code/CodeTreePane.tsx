import { useLayoutEffect, useMemo, useRef, useState } from 'react'

import { readAccountStorage, writeAccountStorage } from '../../app/accountStorage'
import { t } from '../../i18n'
import { IconButton } from '../ui/icon-button'

import { CodeTree } from './CodeTree'
import { gitEntries, parentsOf } from './codeTreePaths'
import { CollapseAll, ExpandAll } from './icons'

import type { GitChange } from '../../lib/projectWorkspace'
import type { ReactNode } from 'react'

export function CodeTreePane({ diff, children }: { diff?: boolean; children: ReactNode }) {
  const pane = useRef<HTMLElement>(null)
  const key = diff ? 'ngertiin.code.diffTreeWidth' : 'ngertiin.code.explorerWidth'
  const [available, setAvailable] = useState(0)
  const [preferred, setPreferred] = useState(() => Number(readAccountStorage(key)) || 0)
  const [draggingWidth, setDraggingWidth] = useState<number | null>(null)
  const min = 160
  const max = Math.max(min, Math.min(560, available - 256))
  const normal = diff ? Math.min(256, available * 0.4) : 256
  const width = Math.round(Math.min(max, Math.max(min, draggingWidth ?? (preferred || normal))))
  const resize = (next: number) => setPreferred(Math.min(max, Math.max(min, next)))

  useLayoutEffect(() => {
    const parent = pane.current?.parentElement

    if (!parent) return
    const measure = () => setAvailable(parent.clientWidth)
    const observer = new ResizeObserver(measure)

    measure()
    observer.observe(parent)

    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    if (preferred) writeAccountStorage(key, String(preferred))
  }, [key, preferred])

  return (
    <aside
      ref={pane}
      className="code-tree-pane relative flex min-h-0 min-w-0 shrink-0 flex-col border-l border-line-control/60 bg-surface"
      style={{ width: available && available < 416 ? 'min(80%, 16rem)' : width }}
      aria-label={diff ? t('Changed files') : t('File explorer')}
    >
      <div
        role="separator"
        tabIndex={0}
        aria-label={t('Resize file explorer')}
        aria-orientation="vertical"
        aria-valuenow={width}
        aria-valuemin={min}
        aria-valuemax={max}
        className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize touch-none hover:bg-state-selected focus-visible:bg-state-selected"
        onDoubleClick={() => {
          setPreferred(0)
          writeAccountStorage(key, '')
        }}
        onPointerDown={(event) => {
          const handle = event.currentTarget
          const origin = event.clientX
          let latest = width
          let frame: number | undefined

          handle.setPointerCapture(event.pointerId)
          handle.onpointermove = (e) => {
            latest = Math.min(max, Math.max(min, width + origin - e.clientX))
            if (frame !== undefined) return
            frame = window.requestAnimationFrame(() => {
              frame = undefined
              setDraggingWidth(latest)
            })
          }
          handle.onlostpointercapture = () => {
            if (frame !== undefined) window.cancelAnimationFrame(frame)
            handle.onpointermove = null
            handle.onlostpointercapture = null
            setDraggingWidth(null)
            resize(latest)
          }
        }}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
          event.preventDefault()
          resize(width + (event.key === 'ArrowLeft' ? 16 : -16))
        }}
      />
      {children}
    </aside>
  )
}

export function ChangedFiles({
  files,
  selected,
  open,
}: {
  files: GitChange[]
  selected?: string
  open: (path: string) => void
}) {
  const { parents, paths, status } = useMemo(() => {
    const directories = [...new Set(files.flatMap((file) => parentsOf(file.path)))]

    return {
      parents: directories,
      paths: [...directories, ...files.map((file) => file.path)],
      status: gitEntries(files),
    }
  }, [files])
  const [expanded, setExpanded] = useState<string[]>()
  const folders = expanded ?? parents

  return (
    <CodeTreePane diff>
      <div className="flex h-8 shrink-0 items-center gap-2 px-3 text-secondary">
        <span className="font-medium">{t('Files')}</span>
        <span className="mr-auto tabular-nums text-tertiary">{files.length.toLocaleString()}</span>
        <IconButton
          size="sm"
          label={folders.length ? t('Collapse all folders') : t('Expand all folders')}
          icon={folders.length ? <CollapseAll /> : <ExpandAll />}
          onClick={() => setExpanded(folders.length ? [] : parents)}
        />
      </div>
      <CodeTree
        label={t('Changed files')}
        paths={paths}
        status={status}
        selected={selected}
        expanded={folders}
        onExpanded={setExpanded}
        onOpen={open}
        compactPaths
      />
    </CodeTreePane>
  )
}
