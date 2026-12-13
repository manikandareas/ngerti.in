import { useCodeHost } from '../../../app/workspace/code/CodeContext'
import { useQuery } from '@tanstack/react-query'
import { t } from '../../../i18n'
import { projectCheckoutOptions } from '../../../lib/projectRegistry'
import { selectNextWorkspace, useNextWorkspaceSelection } from '../../../lib/taskProjects'
import type { Project } from '../../../lib/projectRegistry'

const control = 'rounded-md border border-line-control bg-surface px-2 py-1 text-xs max-w-[280px]'

export function ProjectCheckoutControl({ teamId, project }: { teamId: string; project: Project }) {
  const host = useCodeHost()
  const legacy = useNextWorkspaceSelection(teamId)
  const selection = host?.draft?.selection ?? legacy
  const update = (next: NonNullable<typeof selection>) =>
    host?.draft
      ? host.chooseDraft({ ...host.draft, inheritCheckout: undefined, selection: next })
      : selectNextWorkspace(teamId, next)
  const options = useQuery({
    queryKey: ['project-checkouts', teamId, project.id],
    queryFn: () => projectCheckoutOptions(teamId, project.id),
    staleTime: 5_000,
    retry: false,
  })

  if (!selection) return null
  const otherWorktrees =
    options.data?.worktrees.filter((item) => !item.unavailable && item.path !== project.rootPath) ??
    []
  const choose = (mode: 'root' | 'worktree' | 'existing') => {
    if (mode === 'existing') {
      if (otherWorktrees[0]) update({ mode, path: otherWorktrees[0].path })
    } else update({ mode })
  }

  return (
    <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-secondary">
      <label htmlFor="project-checkout-mode">{t('Workspace')}</label>
      <select
        id="project-checkout-mode"
        className={control}
        value={selection.mode}
        disabled={!!host?.draft?.models?.length}
        onChange={(event) => choose(event.target.value as typeof selection.mode)}
      >
        <option value="root">{t('Current checkout')}</option>
        <option value="worktree" disabled={!options.data?.canWorktree}>
          {t('New worktree')}
        </option>
        <option value="existing" disabled={!otherWorktrees.length}>
          {t('Existing worktree')}
        </option>
      </select>
      {selection.mode === 'worktree' && options.data?.repositories?.length ? (
        <RepositoryBaseRefs
          repositories={options.data.repositories}
          baseRefs={selection.baseRefs}
          defaultLabel={t('Source HEAD')}
          onChange={(baseRefs) => update({ mode: 'worktree', baseRefs })}
        />
      ) : (
        selection.mode === 'worktree' && (
          <select
            aria-label={t('Base reference')}
            className={control}
            value={selection.baseRef ?? 'HEAD'}
            onChange={(event) => update({ mode: 'worktree', baseRef: event.target.value })}
          >
            <option value="HEAD">HEAD ({t('current commit')})</option>
            {options.data?.refs.map((ref) => (
              <option key={ref} value={ref}>
                {ref.replace(/^refs\/(heads|remotes|tags)\//, '')}
              </option>
            ))}
          </select>
        )
      )}
      {selection.mode === 'existing' && (
        <select
          aria-label={t('Existing worktree')}
          className={control}
          value={selection.path}
          onChange={(event) => update({ mode: 'existing', path: event.target.value })}
        >
          {otherWorktrees.map((item) => (
            <option key={item.path} value={item.path}>
              {item.branch?.replace(/^refs\/heads\//, '') || item.path}
            </option>
          ))}
        </select>
      )}
      {options.isPending && <span>{t('Checking computer…')}</span>}
      {options.isError && <span>{t('Checkout information unavailable')}</span>}
    </div>
  )
}

export function RepositoryBaseRefs({
  repositories,
  baseRefs,
  onChange,
  disabled,
  defaultLabel,
}: {
  repositories: { relativePath: string; refs: string[] }[]
  baseRefs?: Record<string, string>
  onChange: (refs: Record<string, string>) => void
  disabled?: boolean
  defaultLabel: string
}) {
  return (
    <div className="grid gap-1 text-xs text-secondary">
      {repositories.map((repo) => (
        <label key={repo.relativePath} className="flex flex-wrap items-center gap-1">
          <span>{repo.relativePath}</span>
          <select
            aria-label={t('Base reference') + ' · ' + repo.relativePath}
            className={control}
            value={baseRefs?.[repo.relativePath] ?? ''}
            disabled={disabled}
            onChange={(event) => {
              const refs = { ...baseRefs }

              if (event.target.value) refs[repo.relativePath] = event.target.value
              else delete refs[repo.relativePath]
              onChange(refs)
            }}
          >
            <option value="">{defaultLabel}</option>
            {repo.refs.map((ref) => (
              <option key={ref} value={ref}>
                {ref.replace(/^refs\/(heads|remotes|tags)\//, '')}
              </option>
            ))}
          </select>
        </label>
      ))}
      <p className="text-tertiary">
        {t(
          'Only the selected Git folders are copied to this new workspace. Other project files stay at the original folder.',
        )}
      </p>
    </div>
  )
}
