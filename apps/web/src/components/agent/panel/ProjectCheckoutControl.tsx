import { useQuery } from '@tanstack/react-query'

import { useCodeHost } from '../../../app/workspace/code/CodeContext'
import { t } from '../../../i18n'
import { projectCheckoutOptions } from '../../../lib/projectRegistry'
import { selectNextWorkspace, useNextWorkspaceSelection } from '../../../lib/taskProjects'
import { ChevronDown, GitBranch, GitFork, Folder } from '../../code/icons'
import { Button } from '../../ui/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '../../ui/popover'
import { AppSelect } from '../../ui/select'

import type { Project } from '../../../lib/projectRegistry'

function refName(ref: string) {
  return ref.replace(/^refs\/(heads|remotes|tags)\//, '')
}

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
    enabled: host?.projectOnline !== false,
    staleTime: 5_000,
    retry: false,
  })

  if (!selection) return null
  const otherWorktrees =
    options.data?.worktrees.filter((item) => !item.unavailable && item.path !== project.rootPath) ??
    []
  const root = options.data?.worktrees.find((item) => item.path === project.rootPath)
  const head = root?.branch ? refName(root.branch) : (root?.head?.slice(0, 8) ?? 'HEAD')
  const folders = options.data?.repositories
  const toolbar = Boolean(host?.draft)
  const variant = toolbar ? 'toolbar' : 'field'
  const refs = options.data?.refs.filter((ref) => ref !== 'HEAD') ?? []
  const checkout =
    selection.mode === 'existing'
      ? otherWorktrees.find((w) => w.path === selection.path)
      : undefined
  const workspace = (
    <AppSelect
      variant={variant}
      size="sm"
      ariaLabel={t('Workspace')}
      icon={toolbar && (selection.mode === 'root' ? <Folder size={15} /> : <GitFork size={15} />)}
      className="code-workspace-control min-w-0 max-w-44"
      value={selection.mode}
      disabled={Boolean(host?.draft?.models?.length)}
      valueLabel={toolbar && selection.mode === 'root' ? t('Local') : undefined}
      onValueChange={(mode) => {
        if (mode === selection.mode) return
        if (mode === 'existing' && otherWorktrees[0]) update({ mode, path: otherWorktrees[0].path })
        else if (mode === 'root' || mode === 'worktree') update({ mode })
      }}
      options={[
        { value: 'root', label: t('Current checkout'), description: project.rootPath },
        { value: 'worktree', label: t('New worktree'), disabled: !options.data?.canWorktree },
        { value: 'existing', label: t('Existing worktree'), disabled: !otherWorktrees.length },
      ]}
    />
  )
  const branch =
    selection.mode === 'worktree' && folders?.length ? (
      <Popover>
        <PopoverTrigger render={<Button variant="plain" className="code-context-button" />}>
          <GitBranch />
          <span className="truncate">{t('Base branches')}</span>
          <ChevronDown size={13} />
        </PopoverTrigger>
        <PopoverContent className="w-80">
          <div className="grid gap-3 overflow-y-auto p-3">
            <PopoverTitle className="font-medium">{t('Base branches')}</PopoverTitle>
            <RepositoryBaseRefs
              repositories={folders}
              baseRefs={selection.baseRefs}
              defaultLabel={t('Source HEAD')}
              onChange={(baseRefs) => update({ mode: 'worktree', baseRefs })}
            />
          </div>
        </PopoverContent>
      </Popover>
    ) : options.isError ? (
      <Button
        variant="plain"
        className="code-context-button"
        title={t('Checkout information unavailable')}
        onClick={() => void options.refetch()}
      >
        <GitBranch />
        <span className="truncate">{t('Retry')}</span>
      </Button>
    ) : selection.mode === 'existing' ? (
      <AppSelect
        variant={variant}
        size="sm"
        ariaLabel={t('Existing worktree')}
        icon={<GitBranch size={15} />}
        className="min-w-0 max-w-60"
        value={selection.path}
        placeholder={checkout?.branch ?? t('Choose worktree')}
        onValueChange={(path) => update({ mode: 'existing', path })}
        options={otherWorktrees.map((item) => ({
          value: item.path,
          label: item.branch ? refName(item.branch) : item.head?.slice(0, 8) || item.path,
          description: item.path,
        }))}
      />
    ) : selection.mode === 'worktree' ||
      (toolbar && (project.repositoryRoot || options.data?.canWorktree || options.isPending)) ? (
      <AppSelect
        variant={variant}
        size="sm"
        icon={<GitBranch size={15} />}
        ariaLabel={selection.mode === 'root' ? t('Branch') : t('Base reference')}
        className="min-w-0 max-w-60"
        value={selection.mode === 'worktree' ? (selection.baseRef ?? 'HEAD') : 'current'}
        disabled={options.isPending || (selection.mode === 'root' && !options.data?.canWorktree)}
        valueLabel={options.isPending ? t('Checking…') : undefined}
        onValueChange={(baseRef) => {
          // A draft never checks out another branch in the working directory.
          if (baseRef !== 'current') update({ mode: 'worktree', baseRef })
        }}
        options={[
          selection.mode === 'root'
            ? { value: 'current', label: head, description: t('Current checkout') }
            : { value: 'HEAD', label: head, description: t('Use the current commit') },
          ...(selection.mode === 'root' && folders?.length
            ? []
            : refs
                .filter((ref) => selection.mode !== 'root' || ref !== root?.branch)
                .map((ref) => ({
                  value: ref,
                  label: refName(ref),
                  description: selection.mode === 'root' ? t('Start in a new worktree') : ref,
                }))),
        ]}
      />
    ) : null

  return toolbar ? (
    <>
      {workspace}
      {branch}
    </>
  ) : (
    <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-secondary">
      {t('Workspace')}
      {workspace}
      {branch}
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
          <AppSelect
            size="sm"
            className="min-w-0 max-w-full"
            ariaLabel={`${t('Base reference')} · ${repo.relativePath}`}
            value={baseRefs?.[repo.relativePath] ?? ''}
            disabled={disabled}
            options={[
              { value: '', label: defaultLabel },
              ...repo.refs.map((ref) => ({ value: ref, label: refName(ref) })),
            ]}
            onValueChange={(value) => {
              const refs = { ...baseRefs }

              if (value) refs[repo.relativePath] = value
              else delete refs[repo.relativePath]
              onChange(refs)
            }}
          />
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
