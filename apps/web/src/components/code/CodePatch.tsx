import { atlasErrorInfo } from '../../../host/atlas/error'
import { t } from '../../i18n'
import { Button } from '../ui/button'
import type { PatchLine } from './patchLines'
import { patchControl as control } from './useCodePatch'
import type { PatchProps, Side } from './useCodePatch'
import { useCodePatch } from './useCodePatch'
import { PatchToolbar } from './PatchToolbar'

export function CodePatch(props: PatchProps) {
  const { onQuote, onOpenFile } = props
  const panel = useCodePatch(props)
  const {
    draft,
    path,
    hunks,
    wrap,
    search,
    setQuote,
    error,
    checking,
    point,
    page,
    setPage,
    viewer,
    root,
    query,
    rows,
    limit,
    update,
    outdated,
    select,
    attach,
  } = panel
  const gutter = (line: PatchLine, side: Side) => {
    const value = line[side]

    if (!value) return <span className="inline-block w-10 shrink-0" />
    const marked =
      draft &&
      draft.side === side &&
      value >= Math.min(draft.from, draft.to) &&
      value <= Math.max(draft.from, draft.to) &&
      !outdated
    const label = (side === 'old' ? t('Before') : t('After')) + ' ' + String(value)

    return (
      <button
        type="button"
        className="w-10 shrink-0 select-none px-1 text-right text-tertiary hover:bg-state-hover aria-pressed:bg-state-selected"
        aria-label={t('Comment on {line}', { line: label })}
        aria-pressed={!!marked}
        title={label + ' · ' + t('Click to comment, Shift-click to extend')}
        onClick={(e) => select(side, value, e.shiftKey)}
        disabled={checking}
      >
        {value}
      </button>
    )
  }
  const draw = (line?: PatchLine, side?: Side) => {
    if (!line) return <div />
    const color =
      line.old && !line.next
        ? 'bg-status-danger/10 text-status-danger'
        : !line.old && line.next
          ? 'bg-status-success/10 text-status-success'
          : line.hunk
            ? 'bg-state-hover text-secondary'
            : 'text-main'
    const hit = search && line.text.toLowerCase().includes(search.toLowerCase())

    return (
      <div
        data-patch-line={line.index}
        className={
          'flex items-start ' +
          color +
          (point === line.index ? ' ring-1 ring-inset ring-line-focus' : '')
        }
      >
        {(line.old || line.next) && side !== 'next' ? gutter(line, 'old') : null}
        {(line.old || line.next) && side !== 'old' ? gutter(line, 'next') : null}
        <span
          className={
            'min-w-0 flex-1 px-1 ' +
            (wrap ? 'whitespace-pre-wrap [overflow-wrap:anywhere]' : 'whitespace-pre') +
            (hit ? ' bg-status-warning/20' : '')
          }
          onDoubleClick={() => {
            if (line.next && side !== 'old') onOpenFile?.(path, line.next)
          }}
        >
          {line.text}
        </span>
      </div>
    )
  }
  const visiblePage = Math.min(page, Math.max(0, Math.ceil(rows.length / limit) - 1))

  return (
    <div ref={root} className="grid min-w-0 gap-2 pt-1">
      <PatchToolbar {...props} panel={panel} />
      {query.isError ? (
        <p role="alert">{atlasErrorInfo(query.error).message}</p>
      ) : query.isPending ? (
        <p>{t('Reading patch…')}</p>
      ) : !query.data.patch ? (
        <p>{t('No changes')}</p>
      ) : (
        <div
          ref={viewer}
          className="max-h-[55vh] overflow-auto rounded-lg border border-line-control bg-surface font-mono leading-5"
          onMouseUp={() => {
            const range = window.getSelection()

            setQuote(
              range &&
                viewer.current?.contains(range.anchorNode) &&
                viewer.current?.contains(range.focusNode)
                ? range.toString().slice(0, 12000)
                : '',
            )
          }}
        >
          <div className={wrap ? 'w-full' : 'w-max min-w-full'}>
            {rows.slice(visiblePage * limit, visiblePage * limit + limit).map((row) =>
              row.both ? (
                <div key={row.both.index}>{draw(row.both)}</div>
              ) : (
                <div
                  key={row.left?.index ?? row.right?.index}
                  className="grid grid-cols-2 divide-x divide-line-control"
                >
                  {draw(row.left, 'old')}
                  {draw(row.right, 'next')}
                </div>
              ),
            )}
          </div>
        </div>
      )}
      {rows.length > limit && (
        <div className="flex items-center gap-2">
          <button
            className={control}
            disabled={!visiblePage}
            onClick={() => setPage(visiblePage - 1)}
          >
            {t('Previous page')}
          </button>
          {visiblePage + 1} / {Math.ceil(rows.length / limit)}
          <button
            className={control}
            disabled={(visiblePage + 1) * limit >= rows.length}
            onClick={() => setPage(visiblePage + 1)}
          >
            {t('Next page')}
          </button>
        </div>
      )}
      {query.data?.truncated && <p>{t('Patch is limited to 256 KiB.')}</p>}
      {onQuote && draft ? (
        <div className="grid gap-2">
          <div>
            {t('Private comment')} · {draft.side === 'old' ? t('Before') : t('After')}{' '}
            {Math.min(draft.from, draft.to)}
            {draft.from !== draft.to ? '–' + String(Math.max(draft.from, draft.to)) : ''}
          </div>
          {outdated && (
            <p role="alert">{t('Outdated comment. Select the lines again in the current diff.')}</p>
          )}
          <textarea
            disabled={checking}
            value={draft.text}
            aria-label={t('Private comment')}
            placeholder={t('Add a review note')}
            rows={3}
            maxLength={5000}
            className="min-w-0 rounded-lg border border-line-control bg-surface p-2 text-main"
            onChange={(e) => update({ ...draft, text: e.target.value })}
          />
          {error && <p role="alert">{error}</p>}
          <div className="flex justify-end gap-1">
            <Button size="sm" disabled={checking} onClick={() => update()}>
              {t('Discard')}
            </Button>
            <Button
              size="sm"
              disabled={!query.isSuccess || !!outdated || !draft.text.trim() || checking}
              onClick={() => void attach()}
            >
              {checking ? t('Checking…') : t('Attach comment')}
            </Button>
          </div>
        </div>
      ) : onQuote && hunks.length > 0 ? (
        <p className="text-tertiary">
          {t('Select a line number to comment. Shift-click another to extend the range.')}
        </p>
      ) : null}
    </div>
  )
}
