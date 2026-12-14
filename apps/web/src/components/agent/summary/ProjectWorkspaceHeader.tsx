import { FolderGit2, GitBranch, FileDiff, GitPullRequest, Play, Terminal } from 'lucide-react'

import { t } from '../../../i18n'
import { Row, Chevron } from '../../secondary-sidebar/rows'
import { Button } from '../../ui/button'
import { Input } from '../../ui/input'
import { AppSelect } from '../../ui/select'

import { WorkspaceRetention } from './WorkspaceRetention'

import type { ProjectWorkspaceModel } from './useProjectWorkspace.ts'

export function ProjectWorkspaceHeader({ workspace }: { workspace: ProjectWorkspaceModel }) {
  const {
    teamId,
    sessionId,
    path,
    projectId,
    scratch,
    projectFork,
    parentSessionId,
    canFork,
    onOpenSession,
    detailsOnly,
    setFork,
    tab,
    setTab,
    setSelection,
    promoting,
    promoteName,
    setPromoteName,
    setTerminal,
    setSelectedRepository,
    actionRepository,
    setActionRepository,
    retention,
    retained,
    activeTab,
    layout,
    repositories,
    currentRepository,
    terminalRepository,
    promote,
  } = workspace

  return (
    <div className="mt-1 grid grid-cols-1 min-w-0 gap-2">
      {!detailsOnly && (
        <p className="truncate text-xs text-tertiary" title={path}>
          {path}
        </p>
      )}
      {parentSessionId && !projectFork && (
        <Button
          variant="plain"
          className="text-xs text-secondary underline text-left"
          onClick={() => onOpenSession(parentSessionId)}
        >
          {t('Open parent conversation')}
        </Button>
      )}
      {projectFork && (
        <div className="text-xs text-secondary">
          <p>
            {projectFork.kind === 'side-chat' ? t('Portable side chat') : t('Portable fork')}
            {projectFork.omittedHistory ? ` · ${t('Recent history only')}` : ''}
          </p>
          <Button
            variant="plain"
            className="underline"
            onClick={() => onOpenSession(projectFork.sourceSessionId)}
          >
            {t('Open source task')}
          </Button>
        </div>
      )}
      {projectId && canFork && !retained && (
        <div className="flex gap-1 flex-wrap">
          <Button size="sm" variant="secondary" onClick={() => setFork('fork')}>
            {t('Fork task')}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setFork('side-chat')}>
            {t('Side chat')}
          </Button>
        </div>
      )}
      {scratch &&
        !projectId &&
        (promoteName === null ? (
          <Button size="sm" onClick={() => setPromoteName('')}>
            {t('Promote to project')}
          </Button>
        ) : (
          <form
            className="grid gap-1"
            onSubmit={(event) => {
              event.preventDefault()
              void promote()
            }}
          >
            <Input
              aria-label={t('Project name')}

              value={promoteName}
              onChange={(event) => setPromoteName(event.target.value)}
              placeholder={t('Project name')}
              maxLength={200}
            />
            <Button size="sm" type="submit" disabled={promoting}>
              {t('Create project from folder')}
            </Button>
          </form>
        ))}
      {!detailsOnly && retention.data && (
        <WorkspaceRetention teamId={teamId} sessionId={sessionId} retention={retention.data} />
      )}
      {!detailsOnly && (
        <ul aria-label={t('Workspace tools')} className="-mx-2.5">
          {(
            [
              {
                id: 'files',
                title: path.split('/').findLast(Boolean) ?? t('Workspace'),
                note: path,
                icon: <FolderGit2 />,
              },
              {
                id: 'git',
                title: t('Git'),
                note: t('Branches and history'),
                icon: <GitBranch />,
              },
              {
                id: 'changes',
                title: t('Changes'),
                note: t('Review, stage and commit'),
                icon: <FileDiff />,
              },
              {
                id: 'pulls',
                title: t('Pull requests'),
                note: t('Open or update one from this branch'),
                icon: <GitPullRequest />,
              },
              ...(projectId
                ? [
                    {
                      id: 'actions' as const,
                      title: t('Actions'),
                      note: t('The project’s own commands'),
                      icon: <Play />,
                    },
                  ]
                : []),
            ] as const
          )
            .filter((item) => !retained || item.id === 'changes')
            .map((item) => (
              <Row
                key={item.id}
                icon={item.icon}
                title={item.title}
                note={item.note}
                expanded={activeTab === item.id}
                onClick={() => {
                  setSelection(undefined)
                  setTab(activeTab === item.id ? null : item.id)
                }}
                end={<Chevron open={activeTab === item.id} />}
              />
            ))}
          {!retained && (
            <Row
              icon={<Terminal />}
              title={t('Terminal')}
              note={t('Workspace terminal')}
              onClick={() => setTerminal({ repository: terminalRepository })}
              end={<Chevron open={false} />}
            />
          )}
        </ul>
      )}
      {activeTab && repositories.length > 0 && (
        <div className="grid gap-1 text-xs text-secondary">
          {activeTab === 'files' ? (
            <p>
              {layout.data?.shared
                ? t('Shared project folder; only configured repositories are checkpointed.')
                : t('Isolated repository layout; other project folders are excluded.')}
            </p>
          ) : (
            <label className="grid gap-1">
              {t('Repository')}
              <AppSelect
                size="sm"
                className="min-w-0"
                ariaLabel={t('Workspace repository')}
                value={tab === 'actions' ? (actionRepository ?? '') : (currentRepository ?? '')}
                onValueChange={(next) => {
                  if (tab === 'actions') setActionRepository(next || undefined)
                  else {
                    setSelectedRepository(next)
                    setSelection(undefined)
                  }
                }}
                options={[
                  ...(tab === 'actions' ? [{ value: '', label: t('Workspace root') }] : []),
                  ...repositories.map((row) => ({
                    value: row.relativePath,
                    label: row.relativePath,
                  })),
                ]}
              />
            </label>
          )}
        </div>
      )}
    </div>
  )
}
