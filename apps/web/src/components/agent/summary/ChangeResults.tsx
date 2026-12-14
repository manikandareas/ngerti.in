import { useQuery } from '@tanstack/react-query'
import { FileDiff } from 'lucide-react'

import { atlasErrorInfo } from '../../../../host/atlas/error.ts'
import { t } from '../../../i18n'
import { workspacePatch, workspaceBindingQueryKey } from '../../../lib/projectWorkspace'
import { ChangeSearch } from '../../code/ChangeSearch'
import { CodePatch } from '../../code/CodePatch'
import { Modal } from '../../Modal'
import { Badge } from '../../ui/badge'
import { Button } from '../../ui/button'

import { WorkspaceRestoreDialog } from './WorkspaceRestoreDialog'

import type { WorkspaceChangesModel } from './useWorkspaceChanges.ts'
import type { DiffSelection, WorkspaceBinding } from '../../../lib/projectWorkspace'

export function ChangeResults({ changes }: { changes: WorkspaceChangesModel }) {
  const {
    teamId,
    sessionId,
    binding,
    retained,
    inline,
    onOpenFile,
    onQuote,
    active,
    initialHunk,
    onHunk,
    mode,
    selected,
    setSelected,
    focus,
    choose,
    restore,
    setRestore,
    git,
    historical,
    repo,
    selection,
    enabled,
    diff,
  } = changes

  return (
    <>
      {enabled &&
        (diff.isPending ? (
          <p className="text-secondary">{t('Reading changes…')}</p>
        ) : diff.isError ? (
          <p className="text-secondary">{atlasErrorInfo(diff.error).message}</p>
        ) : (
          <>
            {inline && active && diff.data.files.length > 0 && (
              <ChangeSearch
                key={JSON.stringify(selection)}
                teamId={teamId}
                sessionId={sessionId}
                selection={selection}
                paths={diff.data.files.filter((file) => !file.binary).map((file) => file.path)}
                open={(hit, query) =>
                  choose(
                    { ...selection, path: hit.path },
                    { line: hit.index, query, nonce: Date.now() },
                  )
                }
              />
            )}
            <div className="max-h-64 overflow-y-auto">
              {diff.data?.files.map((file) => (
                <Button
                  variant="plain"
                  key={file.path}
                  aria-expanded={inline ? file.path === selected?.path : undefined}
                  className="flex h-9 w-full min-w-0 items-center gap-2 rounded-lg px-2 text-left text-[13px] hover:bg-state-hover aria-expanded:bg-state-selected"
                  title={file.oldPath ? `${file.oldPath} → ${file.path}` : file.path}
                  onClick={() =>
                    choose(
                      inline && file.path === selected?.path
                        ? null
                        : { ...selection, path: file.path },
                    )
                  }
                >
                  <FileDiff className="size-4 shrink-0 text-tertiary" />
                  <span className="min-w-0 flex-1 truncate text-main">{file.path}</span>
                  {file.binary ? (
                    t('Binary')
                  ) : (
                    <span className="inline-flex items-center gap-1.5">
                      {file.status.startsWith('?') && (
                        <Badge variant="subtle">{t('Untracked')}</Badge>
                      )}
                      {file.added != null || file.removed != null ? (
                        <span className="inline-flex gap-1.5 font-mono text-xs tabular-nums">
                          <span className="text-status-success">
                            +{(file.added ?? 0).toLocaleString()}
                          </span>
                          <span className="text-status-danger">
                            −{(file.removed ?? 0).toLocaleString()}
                          </span>
                        </span>
                      ) : (
                        !file.status.startsWith('?') && (
                          <Badge variant="subtle">{file.status}</Badge>
                        )
                      )}
                    </span>
                  )}
                </Button>
              ))}
            </div>
            {!diff.data?.files.length && <p className="text-secondary">{t('No changes')}</p>}
            {diff.data?.truncated && (
              <p className="text-tertiary">{t('Change list is truncated')}</p>
            )}
          </>
        ))}
      {!repo && git.isSuccess && mode !== 'run' && (
        <p className="text-secondary">{t('Git diff is unavailable for this workspace.')}</p>
      )}
      {restore && (
        <WorkspaceRestoreDialog
          teamId={teamId}
          sessionId={sessionId}
          source={restore}
          onClose={() => setRestore(null)}
        />
      )}
      {selected && inline && enabled && (
        <CodePatch
          key={JSON.stringify({ ...selection, path: selected.path })}
          active={active}
          binding={binding}
          teamId={teamId}
          sessionId={sessionId}
          selection={{ ...selection, path: selected.path }}
          focus={focus}
          initialHunk={initialHunk}
          onHunk={onHunk}
          onOpenFile={historical || retained ? undefined : onOpenFile}
          onQuote={onQuote}
          onClose={() => choose(null)}
        />
      )}
      {selected && !inline && (
        <PatchDialog
          binding={binding}
          teamId={teamId}
          sessionId={sessionId}
          selection={selected}
          onClose={() => setSelected(null)}
        />
      )}
    </>
  )
}

function PatchDialog({
  binding,
  teamId,
  sessionId,
  selection,
  onClose,
}: {
  teamId: string
  sessionId: string
  binding: WorkspaceBinding
  selection: DiffSelection
  onClose: () => void
}) {
  const query = useQuery({
    queryKey: [...workspaceBindingQueryKey(teamId, sessionId, binding), 'patch', selection],
    queryFn: () => workspacePatch(teamId, sessionId, selection),
    retry: false,
  })
  const patch = query.data?.patch ?? ''
  const lines = patch.split('\n')

  return (
    <Modal open onClose={onClose} title={selection.path ?? t('Diff')} width={900}>
      <div className="p-4">
        {query.isError ? (
          <p className="text-sm text-secondary">{atlasErrorInfo(query.error).message}</p>
        ) : query.isPending ? (
          <p className="text-sm text-secondary">{t('Reading patch…')}</p>
        ) : (
          <pre className="max-h-[65vh] overflow-auto rounded-lg border border-line-control bg-surface p-3 text-xs leading-5 text-main">
            {lines.length <= 1800
              ? lines.map((line, index) => (
                  <span
                    key={index}
                    className={
                      line.startsWith('+') && !line.startsWith('+++')
                        ? 'text-status-success'
                        : line.startsWith('-') && !line.startsWith('---')
                          ? 'text-status-danger'
                          : line.startsWith('@@')
                            ? 'text-tertiary'
                            : undefined
                    }
                  >
                    {line}
                    {'\n'}
                  </span>
                ))
              : patch}
          </pre>
        )}
        {query.data?.truncated && (
          <p className="mt-2 text-xs text-tertiary">{t('Patch is limited to 256 KiB.')}</p>
        )}
      </div>
    </Modal>
  )
}
