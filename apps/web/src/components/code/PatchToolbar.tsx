import { t } from '../../i18n'
import { Button } from '../ui/button'
import type { PatchOptions } from '../../lib/projectWorkspace'
import { patchControl as control } from './useCodePatch'
import type { PatchProps } from './useCodePatch'
import type { useCodePatch } from './useCodePatch'

export function PatchToolbar({
  panel,
  selection,
  onOpenFile,
  onQuote,
  onClose,
}: PatchProps & { panel: ReturnType<typeof useCodePatch> }) {
  const {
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
    quote,
    checking,
    point,
    setPage,
    lines,
    hunks,
    matches,
    navigate,
  } = panel

  return (
    <>
      {' '}
      <div className="flex flex-wrap items-center gap-1">
        <strong className="mr-auto truncate font-medium text-main" title={path}>
          {selection.path}
        </strong>
        {onOpenFile && (
          <Button
            size="sm"
            onClick={() =>
              onOpenFile(
                path,
                draft?.side === 'next'
                  ? draft.from
                  : point !== undefined
                    ? lines[point]?.next
                    : undefined,
              )
            }
          >
            {t('Open file')}
          </Button>
        )}
        {onQuote && quote && (
          <Button
            size="sm"
            onClick={() =>
              onQuote(
                path +
                  '\n' +
                  quote
                    .split('\n')
                    .map((line) => '> ' + line)
                    .join('\n'),
              )
            }
          >
            {t('Quote selection')}
          </Button>
        )}
        <Button size="sm" onClick={onClose}>
          {t('Fold file')}
        </Button>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <button
          className={control}
          aria-pressed={split}
          onClick={() => {
            setSplit(!split)
            setPage(0)
          }}
        >
          {split ? t('Unified') : t('Split')}
        </button>
        <button className={control} aria-pressed={wrap} onClick={() => setWrap(!wrap)}>
          {t('Wrap')}
        </button>
        <button
          className={control}
          aria-pressed={!!options.whitespace}
          disabled={checking}
          onClick={() => {
            setOptions({ ...options, whitespace: options.whitespace ? undefined : 'ignore' })
            setPage(0)
          }}
        >
          {t('Ignore whitespace')}
        </button>
        <select
          className="min-w-0 rounded-md border border-line-control bg-surface p-1"
          aria-label={t('Context lines')}
          value={options.context}
          disabled={checking}
          onChange={(e) => {
            setOptions({ ...options, context: e.target.value as PatchOptions['context'] })
            setPage(0)
          }}
        >
          {['3', '12', '40', '100'].map((n) => (
            <option key={n} value={n}>
              {n} {t('lines')}
            </option>
          ))}
        </select>
        <button className={control} disabled={!hunks.length} onClick={() => navigate(hunks, -1)}>
          {t('Previous hunk')}
        </button>
        <button className={control} disabled={!hunks.length} onClick={() => navigate(hunks, 1)}>
          {t('Next hunk')}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <input
          data-code-search
          value={search}
          className="min-w-24 flex-1 rounded-md border border-line-control bg-surface px-2 py-1"
          aria-label={t('Find in patch')}
          placeholder={t('Find in patch')}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              navigate(matches, e.shiftKey ? -1 : 1)
            }
          }}
        />
        {!!search && (
          <>
            <span>{matches.length}</span>
            <button className={control} onClick={() => navigate(matches, -1)}>
              {t('Previous')}
            </button>
            <button className={control} onClick={() => navigate(matches, 1)}>
              {t('Next')}
            </button>
          </>
        )}
      </div>
    </>
  )
}
