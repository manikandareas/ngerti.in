import { parsePatchFiles, VirtualizedFileDiff } from '@pierre/diffs'
import { FileDiff, useVirtualizer } from '@pierre/diffs/react'
import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { atlasErrorInfo } from '../../../host/atlas/error'
import { useStableCallback } from '../../hooks/useStableCallback'
import { useTheme } from '../../hooks/useTheme'
import { t } from '../../i18n'
import { Button } from '../ui/button'
import { Textarea } from '../ui/textarea'

import { CodeFileSearch } from './CodeFileSearch'
import { codeHighlighter } from './codeHighlighter'
import { PatchToolbar } from './PatchToolbar'
import { useCodePatch } from './useCodePatch'

import type { PatchProps } from './useCodePatch'
import type { DiffLineAnnotation, SelectedLineRange } from '@pierre/diffs'

type LineClick = { annotationSide: 'additions' | 'deletions'; lineNumber: number; event: MouseEvent }
const EMPTY_ANNOTATIONS: DiffLineAnnotation[] = []

function readPatch(patch?: string) {
  if (!patch) return
  try {
    const files = parsePatchFiles(patch).flatMap((part) => part.files)

    if (files.length === 1 && files[0].hunks.length) return files[0]
  } catch {
    // Git can emit metadata-only or incomplete diffs. Keep the original patch readable.
  }
}

export const CodePatch = memo(function CodePatch(props: PatchProps) {
  const { onQuote, onOpenFile, header, view } = props
  const panel = useCodePatch(props)
  const {
    draft,
    path,
    search,
    setSearch,
    setQuote,
    quote,
    error,
    checking,
    point,
    root,
    query,
    update,
    outdated,
    select,
    attach,
    headers,
    lines,
  } = panel
  const { resolved } = useTheme()
  const [finding, setFinding] = useState(false)
  const viewport = useVirtualizer()
  const display = useRef<{
    node: HTMLElement
    instance: Pick<VirtualizedFileDiff, 'getLinePosition'>
  } | null>(null)
  const viewer = useRef<HTMLDivElement>(null)
  const patch = query.data?.patch
  const diff = useMemo(
    () => (query.data?.truncated ? undefined : readPatch(patch)),
    [patch, query.data?.truncated],
  )
  const line = point === undefined ? undefined : lines[point]
  const number = line?.next ?? line?.old
  const side = line?.next ? 'additions' : 'deletions'
  const range = useMemo<SelectedLineRange | null>(
    () =>
      draft && !outdated
        ? {
            side: draft.side === 'next' ? 'additions' : 'deletions',
            start: Math.min(draft.from, draft.to),
            end: Math.max(draft.from, draft.to),
          }
        : number
          ? { side, start: number, end: number }
          : null,
    [draft, outdated, number, side],
  )
  const canQuote = Boolean(onQuote)
  const handleLineNumberClick = useStableCallback(({ annotationSide, lineNumber, event }: LineClick) =>
    select(annotationSide === 'deletions' ? 'old' : 'next', lineNumber, event.shiftKey),
  )
  const handleLineClick = useStableCallback(({ annotationSide, lineNumber, event }: LineClick) => {
    if (event.detail === 2 && annotationSide === 'additions' && !header.file.status.startsWith('D'))
      onOpenFile?.(path, lineNumber)
  })
  const handlePostRender = useStableCallback((node: HTMLElement, instance: unknown, phase: string) => {
    if (phase !== 'unmount' && instance instanceof VirtualizedFileDiff)
      display.current = { node, instance }
  })
  const fileDiffOptions = useMemo(
    () => ({
      theme: resolved === 'dark' ? 'pierre-dark' : 'github-light',
      themeType: resolved,
      preferredHighlighter: codeHighlighter,
      disableFileHeader: true,
      diffStyle: view.split ? ('split' as const) : ('unified' as const),
      diffIndicators: 'bars' as const,
      overflow: view.wrap ? ('wrap' as const) : ('scroll' as const),
      hunkSeparators: 'line-info' as const,
      onLineNumberClick: canQuote ? handleLineNumberClick : undefined,
      onLineClick: handleLineClick,
      onPostRender: handlePostRender,
    }),
    [resolved, view.split, view.wrap, canQuote, handleLineNumberClick, handleLineClick, handlePostRender],
  )
  const closeFind = () => {
    setFinding(false)
    setSearch('')
  }
  const currentLine = draft?.side === 'next' && !outdated ? draft.to : line?.next

  useLayoutEffect(() => {
    if (!number || !viewport || headers || !diff) return
    const frame = requestAnimationFrame(() => {
      viewport.scrollSpanIntoView({
        align: 'center',
        resolveSpan: () => {
          const current = display.current
          const position = current?.instance.getLinePosition(number, side)

          if (!current || !position) return

          return {
            top: viewport.getOffsetInScrollContainer(current.node) + position.top,
            height: position.height,
          }
        },
        onDone: () => {},
      })
    })

    return () => cancelAnimationFrame(frame)
  }, [number, side, viewport, headers, diff, props.focus?.nonce])

  const comment =
    onQuote && draft ? (
      <div className="grid min-w-0 grid-cols-1 gap-2 bg-surface-sunken p-2 font-sans text-xs text-secondary">
        <div>
          {t('Private comment')} · {draft.side === 'old' ? t('Before') : t('After')}{' '}
          {Math.min(draft.from, draft.to)}
          {draft.from !== draft.to ? `–${String(Math.max(draft.from, draft.to))}` : ''}
        </div>
        {outdated && (
          <p role="alert">{t('Outdated comment. Select the lines again in the current diff.')}</p>
        )}
        <Textarea
          disabled={checking}
          value={draft.text}
          aria-label={t('Private comment')}
          placeholder={t('Add a review note')}
          rows={2}
          maxLength={5000}
          onChange={(e) => update({ ...draft, text: e.target.value })}
        />
        {error && <p role="alert">{error}</p>}
        <div className="flex flex-wrap justify-end gap-1">
          <Button variant="ghost" size="sm" disabled={checking} onClick={() => update()}>
            {t('Discard')}
          </Button>
          <Button
            size="sm"
            disabled={!query.isSuccess || Boolean(outdated) || !draft.text.trim() || checking}
            onClick={() => void attach()}
          >
            {checking ? t('Checking…') : t('Attach comment')}
          </Button>
        </div>
      </div>
    ) : null
  const showInline = Boolean(comment && range && !outdated && diff && !headers)
  const annotationSide = showInline ? range?.side : undefined
  const annotationLine = showInline ? range?.end : undefined
  const lineAnnotations = useMemo<DiffLineAnnotation[]>(
    () =>
      annotationSide && annotationLine !== undefined
        ? [{ side: annotationSide, lineNumber: annotationLine }]
        : EMPTY_ANNOTATIONS,
    [annotationSide, annotationLine],
  )

  return (
    <div ref={root} className="min-w-0">
      <PatchToolbar
        {...header}
        panel={panel}
        find={() => {
          panel.setHeaders(false)
          setFinding(true)
        }}
        openFile={
          onOpenFile && !header.file.status.startsWith('D')
            ? () => onOpenFile(path, currentLine)
            : undefined
        }
      />
      {finding && (
        <div
          className="sticky top-8 z-[1] bg-surface px-2 py-1"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation()
              closeFind()
            }
          }}
        >
          <CodeFileSearch
            find={search}
            missing={Boolean(search) && !panel.matches.length}
            onClose={closeFind}
            onChange={setSearch}
            match={(previous) => panel.navigate(panel.matches, previous ? -1 : 1)}
          />
        </div>
      )}
      {query.isError ? (
        <Button
          variant="plain"
          className="w-full px-3 py-2 text-left text-status-danger"
          onClick={() => void query.refetch()}
        >
          {atlasErrorInfo(query.error).message} {t('Retry')}
        </Button>
      ) : query.isPending ? (
        <div className="h-28 px-3 py-2 text-tertiary">{t('Reading patch…')}</div>
      ) : !patch ? (
        <p className="px-3 py-2 text-tertiary">
          {header.file.binary ? t('Binary file') : t('No changes')}
        </p>
      ) : (
        <div
          className="code-diff-body min-w-0"
          ref={viewer}
          onMouseUp={() => {
            const selection = window.getSelection()
            const own = (node: Node | null) => {
              const tree = node?.getRootNode()

              return viewer.current?.contains(tree instanceof ShadowRoot ? tree.host : node)
            }

            setQuote(
              selection && own(selection.anchorNode) && own(selection.focusNode)
                ? selection.toString().slice(0, 12000)
                : '',
            )
          }}
        >
          {diff && !headers ? (
            <FileDiff
              fileDiff={diff}
              selectedLines={range}
              lineAnnotations={lineAnnotations}
              renderAnnotation={() => comment}
              options={fileDiffOptions}
            />
          ) : (
            <pre
              className={`overflow-x-auto bg-surface-sunken px-3 py-2 font-mono text-xs leading-5 text-main ${view.wrap ? 'whitespace-pre-wrap [overflow-wrap:anywhere]' : ''}`}
            >
              {patch}
            </pre>
          )}
        </div>
      )}
      {query.data?.truncated && (
        <p className="px-3 py-2 text-tertiary">{t('Patch is limited to 256 KiB.')}</p>
      )}
      {!showInline && comment}
      {onQuote && quote && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            const quoted = quote
              .split('\n')
              .map((row) => `> ${row}`)
              .join('\n')

            onQuote(`${path}\n${quoted}`)
            setQuote('')
          }}
        >
          {t('Quote selection')}
        </Button>
      )}
    </div>
  )
})
