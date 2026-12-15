import { atlasErrorInfo } from '../../../../host/atlas/error.ts'
import { t } from '../../../i18n'
import { Button } from '../../ui/button'
import { AppSelect } from '../../ui/select'

import type { WorkspaceChangesModel } from './useWorkspaceChanges.ts'
import type { WorkspaceRun } from '../../../lib/projectWorkspace'

const runStatus = (state: WorkspaceRun['state']) =>
  ({
    capturing: t('Capturing checkout'),
    awaiting_end: t('Run is in progress'),
    pending: t('Waiting for native confirmation'),
    ready: t('Ready'),
    partial: t('Some repositories unavailable'),
    unavailable: t('Checkpoint unavailable'),
    failed: t('Checkpoint capture failed'),
  })[state]

export function RunChanges({ changes }: { changes: WorkspaceChangesModel }) {
  const {
    retained,
    workspaceId,
    workspacePath,
    mode,
    setRunRepository,
    runId,
    setRunId,
    choose,
    setRestore,
    restores,
    runs,
    older,
    currentRun,
    options,
    historical,
    runRepositories,
    selectedRunRepository,
    selectedState,
    runReady,
  } = changes

  return (
    <>
      {mode === 'run' && (
        <>
          <AppSelect
            size="sm"
            className="min-w-0"
            ariaLabel={t('Choose run')}
            onOpenChange={(open) => {
              if (open && !retained) void runs.refetch({ cancelRefetch: false })
            }}
            value={currentRun?.id ?? ''}
            onValueChange={(next) => {
              choose(null)
              setRunId(next)
              setRunRepository(undefined)
            }}
            options={[
              ...(!currentRun
                ? [{ value: '', label: runId ? t('Turn') : t('No captured runs') }]
                : []),
              ...options.map((row) => ({
                value: row.id,
                label: `${new Date(row.createdAt).toLocaleString()} · ${
                  row.origin === 'runtime' ? `${t('Runtime started')} · ` : ''
                }${runStatus(selectedState(row))}`,
              })),
            ]}
          />
          {runRepositories.length > 0 && (
            <label className="grid gap-1">
              {t('Run repository')}
              <AppSelect
                size="sm"
                className="min-w-0"
                ariaLabel={t('Run repository')}
                value={selectedRunRepository ?? ''}
                onValueChange={(next) => {
                  choose(null)
                  setRunRepository(next)
                }}
                options={runRepositories.map((row) => ({
                  value: row.relativePath,
                  label: row.relativePath,
                }))}
              />
            </label>
          )}
          {historical && currentRun && (
            <p className="text-tertiary break-all" title={currentRun.path}>
              {t('Previous workspace · review only')}
            </p>
          )}
          {!currentRun && runId && runs.isSuccess && (
            <p role="status">{older.isPending ? t('Loading…') : t('Checkpoint unavailable')}</p>
          )}
          {runs.isError && <p role="alert">{atlasErrorInfo(runs.error).message}</p>}
          {currentRun && <p className="text-secondary">{runStatus(selectedState(currentRun))}</p>}
          {currentRun?.baselineKind === 'observed' && (
            <p className="text-tertiary">
              {t('Runtime observation · earlier edits may be missing. Review only.')}
            </p>
          )}
          {currentRun?.endKind === 'recovered_observed' && (
            <p className="text-tertiary">
              {t('End checkpoint recovered later · may include edits after the run.')}
            </p>
          )}
          {currentRun?.reason === 'runtime_baseline_late' && (
            <p className="text-tertiary">
              {t('The runtime finished before a baseline could be observed.')}
            </p>
          )}
          {currentRun?.reason === 'runtime_execution_changed' && (
            <p className="text-tertiary">
              {t('The original native execution could no longer be confirmed.')}
            </p>
          )}
          {currentRun && runReady && (
            <>
              <p className="text-tertiary">
                {t('Observed checkout changes may include edits from users or other tools.')}
              </p>
              {!retained && !historical && currentRun.baselineKind !== 'observed' && (
                <div className="flex flex-wrap gap-1">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      setRestore({
                        source: 'run',
                        runId: currentRun.id,
                        stage: 'start',
                        repository: selectedRunRepository,
                      })
                    }
                  >
                    {t('Restore before run')}
                  </Button>
                  {currentRun.endKind !== 'recovered_observed' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        setRestore({
                          source: 'run',
                          runId: currentRun.id,
                          stage: 'end',
                          repository: selectedRunRepository,
                        })
                      }
                    >
                      {t('Restore after run')}
                    </Button>
                  )}
                </div>
              )}
            </>
          )}
          {!retained &&
            !historical &&
            restores.data
              ?.filter(
                (row) =>
                  row.workspaceId === workspaceId &&
                  row.workspacePath === workspacePath &&
                  row.repository === selectedRunRepository &&
                  (row.status === 'succeeded' || row.status === 'failed'),
              )
              .map((row) => (
                <Button
                  key={row.id}
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setRestore({
                      source: 'backup',
                      restoreId: row.id,
                      repository: selectedRunRepository,
                    })
                  }
                >
                  {t('Recovery checkpoint')} · {new Date(row.createdAt).toLocaleString()}
                </Button>
              ))}
        </>
      )}
    </>
  )
}
