import { Editor } from '@pierre/diffs/edit'
import { EditProvider, File, Virtualizer } from '@pierre/diffs/react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'

import { useStableCallback } from '../../hooks/useStableCallback'
import { useTheme } from '../../hooks/useTheme'
import { t } from '../../i18n'

import { codeHighlighter } from './codeHighlighter'

import type { CodeTab } from '../../app/workspace/code/codeTabs'
import type { EditorFactory } from '@pierre/diffs/edit'
import type { RefObject } from 'react'

const createEditor: EditorFactory<undefined, undefined> = (type, options, key) =>
  new Editor(type, options, key)

export type SourceEditor = Editor<'file'>
export type SourceRange = { line: number; start: number; end: number }

export function CodeSource({
  path,
  text,
  onChange,
  readOnly,
  tab,
  wrap,
  active,
  onScroll,
  editorRef,
  match,
}: {
  path: string
  text: string
  onChange: (value: string) => void
  readOnly: boolean
  tab: CodeTab
  wrap: boolean
  active: boolean
  onScroll: (offset: number) => void
  editorRef: RefObject<SourceEditor | null>
  match?: SourceRange
}) {
  const { resolved } = useTheme()
  const holder = useRef<HTMLDivElement>(null)
  const [file, setFile] = useState({ name: path, contents: text })
  const [echo, setEcho] = useState(text)
  const opened = useRef<number | undefined>(undefined)
  const content = useRef<HTMLElement | null>(null)
  const [ready, setReady] = useState(false)

  // Keep the same document for editor echoes so typing does not reset undo or the caret.
  if (text !== echo || (readOnly && file.contents !== text)) {
    setFile({ name: path, contents: text })
    setEcho(text)
  }
  const changed = useStableCallback((value: string) => {
    setEcho(value)
    onChange(value)
  })
  const initial = useRef(tab.scroll)
  const publish = useStableCallback(onScroll)

  useLayoutEffect(() => {
    const viewport = holder.current?.firstElementChild

    if (!viewport) return
    let pending: number | null = null
    let timer: number | undefined
    const flush = () => {
      window.clearTimeout(timer)
      timer = undefined
      if (pending !== null) {
        publish(pending)
        pending = null
      }
    }
    const scroll = () => {
      if (!viewport.clientHeight) return
      pending = viewport.scrollTop
      window.clearTimeout(timer)
      timer = window.setTimeout(flush, 200)
    }

    viewport.addEventListener('scroll', scroll, { passive: true })
    window.addEventListener('pagehide', flush)

    return () => {
      viewport.removeEventListener('scroll', scroll)
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [publish])

  const reveal = useStableCallback(() => {
    const viewport = holder.current?.firstElementChild

    if (!active || !ready || !viewport) return
    if (opened.current === undefined && initial.current !== undefined && !match) {
      viewport.scrollTo({ top: initial.current })
      opened.current = tab.reveal ?? 0

      return
    }
    if (!match && opened.current === (tab.reveal ?? 0)) return
    opened.current = tab.reveal ?? 0
    const line = match?.line ?? tab.line

    if (!line) return
    if (editorRef.current && match) {
      editorRef.current.setSelections(
        [
          {
            start: { line: line - 1, character: match.start },
            end: { line: line - 1, character: match.end },
            direction: 'forward',
          },
        ],
        { preserveFocus: true, align: 'center' },
      )
    } else if (editorRef.current) {
      editorRef.current.focus({ lineNumber: line, character: Math.max(0, (tab.column ?? 1) - 1) })
    } else {
      viewport.scrollTo({ top: Math.max(0, (line - 4) * 20) })
      requestAnimationFrame(() =>
        content.current?.shadowRoot
          ?.querySelector(`[data-line="${String(line)}"]`)
          ?.scrollIntoView({ block: 'center' }),
      )
    }
  })

  useLayoutEffect(() => {
    const frame = requestAnimationFrame(reveal)

    return () => cancelAnimationFrame(frame)
  }, [active, match, ready, reveal, tab.reveal])

  const handleAttach = useStableCallback((instance: SourceEditor) => {
    editorRef.current = instance
    setReady(true)
  })
  const handleComplete = useStableCallback(() => {
    editorRef.current = null
  })
  const handleEditChange = useStableCallback(({ file: next }: { file: { contents: string } }) =>
    changed(next.contents),
  )
  const handlePostRender = useStableCallback(
    (node: HTMLElement, _instance: unknown, phase: string) => {
      if (phase === 'unmount') return
      content.current = node
      if (readOnly) setReady(true)
    },
  )
  const editorOptions = useMemo(
    () => ({
      onAttach: handleAttach,
      onComplete: handleComplete,
    }),
    [handleAttach, handleComplete],
  )
  const fileOptions = useMemo(
    () => ({
      theme: resolved === 'dark' ? 'pierre-dark' : 'github-light',
      themeType: resolved,
      preferredHighlighter: codeHighlighter,
      disableFileHeader: true,
      overflow: wrap ? ('wrap' as const) : ('scroll' as const),
      onPostRender: handlePostRender,
    }),
    [resolved, wrap, handlePostRender],
  )
  const selectedLines = useMemo(
    () => (readOnly && match ? { start: match.line, end: match.line } : null),
    [readOnly, match],
  )

  return (
    <EditProvider createEditor={createEditor}>
      <div
        ref={holder}
        className="code-source flex min-h-0 min-w-0 flex-1"
        aria-label={t('Workspace file content')}
      >
        <Virtualizer className="min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain">
          <File
            file={file}
            edit={!readOnly}
            editorOptions={editorOptions}
            onEditChange={handleEditChange}
            options={fileOptions}
            selectedLines={selectedLines}
          />
        </Virtualizer>
      </div>
    </EditProvider>
  )
}
