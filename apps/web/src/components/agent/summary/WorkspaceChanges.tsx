import { t } from '../../../i18n'
import { AppSelect } from '../../ui/select'

import { ChangeResults } from './ChangeResults'
import { RunChanges } from './RunChanges'
import { useWorkspaceChanges } from './useWorkspaceChanges.ts'

import type { DiffSelection } from '../../../lib/projectWorkspace'

export function WorkspaceChanges(props: Parameters<typeof useWorkspaceChanges>[0]) {
  const changes = useWorkspaceChanges(props)
  const {
    retained,
    mode,
    setMode,
    setRunRepository,
    runId,
    setRunId,
    setBaseRef,
    setCommit,
    choose,
    runs,
    currentRun,
    options,
    repo,
    selectedBase,
    selectedCommit,
  } = changes

  return (
    <div className="grid min-w-0 grid-cols-1 gap-2 text-xs">
      <AppSelect
        size="sm"
        className="min-w-0"
        ariaLabel={t('Diff source')}
        onOpenChange={changes.refreshSources}
        value={mode === 'run' && !runId ? 'latest' : mode}
        onValueChange={(value) => {
          choose(null)
          if (value === 'run' || value === 'latest') {
            setRunId(value === 'latest' ? '' : (currentRun?.id ?? runs.data?.[0]?.id ?? ''))
            setRunRepository(undefined)
            setMode('run')
          } else setMode(value as DiffSelection['mode'])
        }}
        options={[
          ...(retained
            ? []
            : [
                { value: 'working', label: t('Uncommitted') },
                { value: 'staged', label: t('Staged') },
                { value: 'unstaged', label: t('Unstaged') },
                { value: 'branch', label: t('Changes against base') },
                { value: 'commit', label: t('Commits') },
              ]),
          { value: 'latest', label: t('Latest turn') },
          { value: 'run', label: t('Turn'), disabled: !options.length },
        ]}
      />
      <RunChanges changes={changes} />
      {mode === 'branch' && (
        <AppSelect
          size="sm"
          className="min-w-0"
          ariaLabel={t('Diff base reference')}
          value={selectedBase}
          onValueChange={(next) => {
            choose(null)
            setBaseRef(next)
          }}
          options={[
            { value: '', label: t('Choose base reference') },
            ...(repo?.baseCommit
              ? [
                  {
                    value: repo.baseCommit,
                    label: `${t('Workspace base')} (${repo.baseCommit.slice(0, 7)})`,
                  },
                ]
              : []),
            ...(repo?.refs ?? []).map((ref) => ({
              value: ref,
              label: ref.replace(/^refs\/(heads|remotes|tags)\//, ''),
            })),
          ]}
        />
      )}
      {mode === 'commit' && (
        <AppSelect
          size="sm"
          className="min-w-0"
          ariaLabel={t('Choose commit')}
          onOpenChange={changes.refreshSources}
          value={selectedCommit}
          onValueChange={(next) => {
            choose(null)
            setCommit(next)
          }}
          options={(repo?.history ?? []).map((item) => ({
            value: item.commit,
            label: `${item.commit.slice(0, 7)} · ${item.title}`,
          }))}
        />
      )}
      <ChangeResults changes={changes} />
    </div>
  )
}
