import { useState } from 'react'

import { t } from '../../i18n'
import { gitBranchLabel, parseGitBranch } from '../../lib/gitBranchLabel'
import { Button } from '../ui/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '../ui/popover'

import { ChevronDown, GitBranch, Search } from './icons'

import type { WorkspaceGit } from '../../lib/projectWorkspace'

/** The checkout's branch; picking another local branch switches to it (only on a clean tree). */
export function BranchPicker({
  git,
  busy,
  onSwitch,
}: {
  git: Extract<WorkspaceGit, { available: true }>
  busy: boolean
  onSwitch: (branch: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const current = git.branch ? parseGitBranch(git.branch).name : ''
  const dirty = git.files.length > 0
  const branches = git.refs
    .filter((ref) => ref.startsWith('refs/heads/'))
    .map((ref) => ref.slice(11))
    .filter((name) => name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => Number(b === current) - Number(a === current) || a.localeCompare(b))

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setQuery('')
      }}
    >
      <PopoverTrigger
        render={<Button variant="plain" className="code-detail-row w-full" />}
        title={git.branch || t('Detached HEAD')}
        aria-label={`${t('Branch')} · ${current || t('Detached HEAD')}`}
      >
        <GitBranch />
        <span className="min-w-0 truncate">
          {git.branch ? gitBranchLabel(git.branch) : t('Detached HEAD')}
        </span>
        <ChevronDown size={14} className="ml-auto" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[var(--anchor-width)] min-w-64" padded={false}>
        <PopoverTitle className="sr-only">{t('Switch branch')}</PopoverTitle>
        <label className="flex items-center gap-2 border-b border-line-control px-3 py-2.5">
          <Search className="size-4 shrink-0 text-tertiary" />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('Search refs…')}
            aria-label={t('Search refs…')}
            className="min-w-0 flex-1 bg-transparent text-[13px] text-main outline-none placeholder:text-tertiary"
          />
        </label>
        {dirty && (
          <p className="px-3 pt-2 text-xs text-tertiary">
            {t('Commit your changes before switching branches.')}
          </p>
        )}
        <div className="grid max-h-72 overflow-y-auto p-1 scrollbar-thin">
          {branches.map((name) => (
            <Button
              key={name}
              variant="plain"
              disabled={name !== current && (dirty || busy)}
              className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] text-main enabled:hover:bg-state-hover disabled:cursor-default data-[current]:bg-state-selected"
              data-current={name === current || undefined}
              onClick={() => {
                setOpen(false)
                if (name !== current) onSwitch(name)
              }}
            >
              <span
                className={`min-w-0 flex-1 truncate ${dirty && name !== current ? 'opacity-60' : ''}`}
              >
                {name}
              </span>
              {name === current && (
                <span className="shrink-0 text-xs text-tertiary">{t('current')}</span>
              )}
            </Button>
          ))}
          {!branches.length && (
            <p className="px-2 py-3 text-center text-xs text-tertiary">
              {t('No matching branches')}
            </p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
