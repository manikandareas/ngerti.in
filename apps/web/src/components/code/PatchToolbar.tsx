import { useState } from 'react'

import { t } from '../../i18n'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import { IconButton } from '../ui/icon-button'
import { Input } from '../ui/input'
import { Popover, PopoverTrigger, PopoverTitle, PopoverContent } from '../ui/popover'
import { AppSelect } from '../ui/select'

import {
  ChevronUp,
  ChevronDown,
  Columns2,
  Rows2,
  Search,
  SlidersHorizontal,
  File,
  X,
} from './icons'

import type { PatchProps, useCodePatch } from './useCodePatch'
import type { PatchOptions } from '../../lib/projectWorkspace'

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
    headers,
    setHeaders,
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

  const [finding, setFinding] = useState(false)
  const showSearch = finding || Boolean(search)
  const closeSearch = () => {
    setSearch('')
    setFinding(false)
  }

  return (
    <>
      <div className="flex min-w-0 items-center gap-0.5">
        <strong className="mr-auto min-w-0 truncate text-[13px] font-medium text-main" title={path}>
          {selection.path}
        </strong>
        <IconButton
          icon={<ChevronUp />}
          label={t('Previous hunk')}
          disabled={!hunks.length}
          onClick={() => navigate(hunks, -1)}
        />
        <IconButton
          icon={<ChevronDown />}
          label={t('Next hunk')}
          disabled={!hunks.length}
          onClick={() => navigate(hunks, 1)}
        />
        <IconButton
          icon={split ? <Rows2 /> : <Columns2 />}
          label={split ? t('Unified') : t('Split')}
          onClick={() => {
            setSplit(!split)
            setPage(0)
          }}
        />
        <IconButton
          data-code-search={showSearch ? undefined : ''}
          aria-expanded={showSearch}
          icon={<Search />}
          label={t('Find in patch')}
          onClick={showSearch ? closeSearch : () => setFinding(true)}
        />
        <Popover>
          <PopoverTrigger
            render={<IconButton icon={<SlidersHorizontal />} label={t('Diff options')} />}
          />
          <PopoverContent align="end" className="w-56">
            <PopoverTitle className="sr-only">{t('Diff options')}</PopoverTitle>
            <div className="grid gap-2.5 p-2">
              <label className="flex items-center gap-2">
                <Checkbox checked={wrap} onCheckedChange={setWrap} />
                {t('Wrap')}
              </label>
              <label className="flex items-center gap-2">
                <Checkbox
                  disabled={checking}
                  checked={Boolean(options.whitespace)}
                  onCheckedChange={(value) => {
                    setOptions({ ...options, whitespace: value ? 'ignore' : undefined })
                    setPage(0)
                  }}
                />
                {t('Ignore whitespace')}
              </label>
              <label className="flex items-center gap-2">
                <Checkbox checked={headers} onCheckedChange={setHeaders} />
                {t('Show Git headers')}
              </label>
              <label className="grid gap-1 text-xs text-secondary">
                {t('Context lines')}{' '}
                <AppSelect
                  size="sm"
                  className="min-w-0"
                  ariaLabel={t('Context lines')}
                  value={options.context ?? '3'}
                  disabled={checking}
                  onValueChange={(next) => {
                    setOptions({ ...options, context: next as PatchOptions['context'] })
                    setPage(0)
                  }}
                  options={['3', '12', '40', '100'].map((value) => ({
                    value,
                    label: `${value} ${t('lines')}`,
                  }))}
                />
              </label>
            </div>
          </PopoverContent>
        </Popover>
        {onOpenFile && (
          <IconButton
            label={t('Open file')}
            icon={<File />}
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
          />
        )}
        <IconButton icon={<X />} label={t('Fold file')} onClick={onClose} />
      </div>
      {onQuote && quote && (
        <Button
          variant="secondary"
          size="sm"
          onClick={() =>
            onQuote(
              `${path}\n${quote
                .split('\n')
                .map((line) => `> ${line}`)
                .join('\n')}`,
            )
          }
        >
          {t('Quote selection')}
        </Button>
      )}

      {showSearch && (
        <div className="flex items-center gap-1">
          <Input
            data-code-search
            autoFocus={finding}
            value={search}
            className="flex-1"
            aria-label={t('Find in patch')}
            placeholder={t('Find in patch')}
            onChange={(e) => {
              setFinding(true)
              setSearch(e.target.value)
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Enter') {
                e.preventDefault()
                navigate(matches, e.shiftKey ? -1 : 1)
              }
              if (e.key === 'Escape') {
                e.stopPropagation()
                closeSearch()
              }
            }}
          />
          <span className="px-1 text-xs tabular-nums text-tertiary">{matches.length}</span>
          <IconButton
            icon={<ChevronUp />}
            label={t('Previous match')}
            disabled={!matches.length}
            onClick={() => navigate(matches, -1)}
          />
          <IconButton
            icon={<ChevronDown />}
            label={t('Next match')}
            disabled={!matches.length}
            onClick={() => navigate(matches, 1)}
          />
          <IconButton icon={<X />} label={t('Close find')} onClick={closeSearch} />
        </div>
      )}
    </>
  )
}
