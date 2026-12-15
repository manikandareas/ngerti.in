import { t } from '../../i18n'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSubmenu,
  MenuSubmenuTrigger,
  MenuTrigger,
} from '../ui/menu'

import { ChevronDown, GitBranch, GitCommit } from './icons'

import type { WorkspaceChangesModel } from '../agent/summary/useWorkspaceChanges'

const shortRef = (ref: string) => ref.replace(/^refs\/(?:heads|remotes|tags)\//, '')

export function CodeDiffSource({ changes }: { changes: WorkspaceChangesModel }) {
  const { mode, choose, setMode, selectedBase, selectedCommit, repo, retained, runId } = changes
  const labels = {
    working: t('Uncommitted'),
    staged: t('Staged'),
    unstaged: t('Unstaged'),
    branch:
      selectedBase === repo?.baseCommit
        ? t('Changes vs base')
        : selectedBase
          ? t('Changes vs {ref}', { ref: shortRef(selectedBase) })
          : t('Changes'),
    commit: selectedCommit ? selectedCommit.slice(0, 7) : t('Commits'),
    run: runId ? t('Turn') : t('Latest turn'),
  }
  const bases = [
    ...new Set([...(repo?.baseCommit ? [repo.baseCommit] : []), ...(repo?.refs ?? [])]),
  ]
  const select = (next: typeof mode, value?: string) => {
    choose(null)
    if (next === 'branch') changes.setBaseRef(value ?? '')
    if (next === 'commit') changes.setCommit(value ?? '')
    if (next === 'run') {
      changes.setRunId(value ?? '')
      changes.setRunRepository(undefined)
    }
    setMode(next)
  }

  return (
    <Menu onOpenChange={changes.refreshSources}>
      <MenuTrigger
        className="flex h-7 min-w-0 max-w-52 items-center gap-1 rounded-md px-1.5 text-main hover:bg-state-hover aria-expanded:bg-state-hover"
        aria-label={t('Diff source')}
        title={labels[mode]}
      >
        <span className="truncate">{labels[mode]}</span>
        <ChevronDown size={12} className="shrink-0 text-tertiary" />
      </MenuTrigger>
      <MenuContent className="w-52">
        {!retained && (
          <>
            <MenuSubmenu>
              <MenuSubmenuTrigger icon={<GitBranch size={15} />} disabled={!bases.length}>
                {t('Changes against base')}
              </MenuSubmenuTrigger>
              <MenuContent className="w-72" side="right">
                {bases.map((ref) => (
                  <MenuItem
                    key={ref}
                    selected={mode === 'branch' && selectedBase === ref}
                    title={ref}
                    onClick={() => select('branch', ref)}
                  >
                    <span className="block truncate">
                      {ref === repo?.baseCommit
                        ? `${t('Workspace base')} · ${ref.slice(0, 7)}`
                        : shortRef(ref)}
                    </span>
                  </MenuItem>
                ))}
              </MenuContent>
            </MenuSubmenu>
            {(['working', 'staged', 'unstaged'] as const).map((value) => (
              <MenuItem key={value} selected={mode === value} onClick={() => select(value)}>
                {labels[value]}
              </MenuItem>
            ))}
            <MenuSeparator />
          </>
        )}
        <MenuItem selected={mode === 'run' && !runId} onClick={() => select('run')}>
          {t('Latest turn')}
        </MenuItem>
        <MenuItem
          disabled={!changes.options.length}
          selected={mode === 'run' && Boolean(runId)}
          onClick={() => select('run', changes.currentRun?.id ?? changes.options[0]?.id)}
        >
          {t('Turn')}
        </MenuItem>
        {!retained && (
          <>
            <MenuSeparator />
            <MenuSubmenu>
              <MenuSubmenuTrigger icon={<GitCommit size={15} />} disabled={!repo?.history.length}>
                {t('Commits')}
              </MenuSubmenuTrigger>
              <MenuContent className="w-80" side="right">
                {repo?.history.map((row) => (
                  <MenuItem
                    key={row.commit}
                    title={row.title}
                    selected={mode === 'commit' && selectedCommit === row.commit}
                    onClick={() => select('commit', row.commit)}
                  >
                    <span className="flex items-center gap-2">
                      <span className="font-mono text-xs text-tertiary">
                        {row.commit.slice(0, 7)}
                      </span>
                      <span className="truncate">{row.title}</span>
                    </span>
                  </MenuItem>
                ))}
              </MenuContent>
            </MenuSubmenu>
          </>
        )}
      </MenuContent>
    </Menu>
  )
}
