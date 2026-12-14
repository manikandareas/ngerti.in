import clsx from 'clsx'
import { Archive, FolderOpen, FolderPlus, GitBranch } from 'lucide-react'

import { t } from '../../i18n'
import { cloneFolderName } from '../../lib/taskProjects'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
  PopoverDescription,
} from '../ui/popover'
import { Tooltip } from '../ui/tooltip'

import {
  iconButton,
  hintClass,
  optionRow,
  optionIcon,
  sectionTitleClass,
} from './projectActionStyles.ts'
import { useProjectPicker } from './useProjectPicker.ts'

export function ProjectPicker({
  asRow,
  ...props
}: Parameters<typeof useProjectPicker>[0] & { asRow?: boolean }) {
  const picker = useProjectPicker(props)

  if (!picker) return null
  const {
    open,
    setOpen,
    archived,
    cloning,
    setCloning,
    source,
    setSource,
    pending,
    busy,
    operation,
    cancelling,
    canClone,
    toggleProjectPicker,
    clearPending,
    provision,
    cancelClone,
    add,
    clone,
    restore,
  } = picker

  return (
    <span className={asRow ? 'block' : 'ml-auto'}>
      <Popover open={open} onOpenChange={toggleProjectPicker}>
        {asRow ? (
          <PopoverTrigger
            render={<Button variant="plain" />}
            className="flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-[13px] text-secondary hover:bg-state-hover focus-visible:bg-state-hover"
          >
            <FolderPlus className="size-4" />
            {t('Add project')}
          </PopoverTrigger>
        ) : (
          <Tooltip
            content={t('Add a project folder')}
            trigger={<PopoverTrigger aria-label={t('Add project')} className={iconButton} />}
          >
            <FolderPlus className="h-3.5 w-3.5" strokeWidth={2} />
          </Tooltip>
        )}
        <PopoverContent padded={false} side="bottom" align="end" sideOffset={8} className="w-72">
          <header className="px-4 pb-2 pt-3.5">
            <PopoverTitle className="text-[14px] font-semibold text-main">
              {t('Add project')}
            </PopoverTitle>
            <PopoverDescription className={clsx(hintClass, 'mt-1 text-[12px]')}>
              {t(
                'Group related tasks in a local folder. New tasks in the project use that folder when running on this computer.',
              )}
            </PopoverDescription>
          </header>
          <div className="grid min-h-0 flex-1 content-start gap-0.5 overflow-y-auto p-1.5">
            <Button
              variant="plain"
              type="button"
              className={optionRow}
              disabled={busy}
              onClick={() => {
                setOpen(false)
                add()
              }}
            >
              <span className={optionIcon}>
                <FolderOpen />
              </span>
              <span className="grid min-w-0">
                <span className="text-[13px] font-medium text-primary">{t('Open folder')}</span>
                <span className={hintClass}>{t('Use a folder on this computer')}</span>
              </span>
            </Button>
            {canClone && (
              <Button
                variant="plain"
                type="button"
                className={optionRow}
                aria-expanded={cloning}
                onClick={() => setCloning((value) => !value)}
              >
                <span className={optionIcon}>
                  <GitBranch />
                </span>
                <span className="grid min-w-0">
                  <span className="text-[13px] font-medium text-primary">
                    {t('Clone repository')}
                  </span>
                  <span className={hintClass}>{t('Copy a Git repository to this computer')}</span>
                </span>
              </Button>
            )}
            {canClone && cloning && (
              <form
                className="grid gap-2 px-2 pb-2 pt-1"
                onSubmit={(event) => {
                  event.preventDefault()
                  void clone()
                }}
              >
                <Input
                  aria-label={t('Repository URL')}
                  autoFocus
                  value={source}
                  disabled={busy || Boolean(pending)}
                  onChange={(event) => setSource(event.target.value)}
                  placeholder="https://github.com/owner/repo.git"
                />
                {pending && operation && (
                  <div role="status" className="grid gap-1.5 text-[12px] text-secondary">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate">
                        {operation.cancelRequestedAt
                          ? t('Stopping clone…')
                          : operation.hostState === 'unknown'
                            ? t('Waiting to confirm clone…')
                            : operation.progress?.phase
                              ? t(operation.progress.phase)
                              : t('Cloning repository…')}
                      </span>
                      {operation.progress?.percent !== undefined && (
                        <span className="tabular-nums text-tertiary">
                          {operation.progress.percent}%
                        </span>
                      )}
                    </div>
                    {operation.progress?.percent !== undefined && !operation.cancelRequestedAt && (
                      <progress
                        aria-label={t('Clone phase progress')}
                        className="h-1 w-full appearance-none overflow-hidden rounded-full bg-surface-sunken [&::-webkit-progress-bar]:bg-surface-sunken [&::-webkit-progress-value]:bg-action-primary [&::-moz-progress-bar]:bg-action-primary"
                        max={100}
                        value={operation.progress.percent}
                      />
                    )}
                  </div>
                )}
                {pending ? (
                  <div className="flex gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="flex-1"
                      disabled={
                        cancelling || (busy && !operation) || Boolean(operation?.cancelRequestedAt)
                      }
                      onClick={() => void cancelClone()}
                    >
                      {cancelling || operation?.cancelRequestedAt
                        ? t('Stop requested')
                        : t('Stop clone')}
                    </Button>
                    {!busy && (
                      <Button
                        type="button"
                        size="sm"
                        className="flex-1"
                        onClick={() => void provision(pending)}
                      >
                        {t('Check operation')}
                      </Button>
                    )}
                  </div>
                ) : (
                  <Button
                    type="submit"
                    size="sm"
                    className="w-full"
                    disabled={busy || !cloneFolderName(source)}
                  >
                    {busy ? t('Working…') : t('Choose location and clone')}
                  </Button>
                )}
                {pending && !busy && (
                  <p className={hintClass}>
                    {t(
                      'Check the previous operation before cloning again. If it cannot be confirmed, inspect the destination on the computer.',
                    )}{' '}
                    <Button
                      variant="plain"
                      type="button"
                      className="underline hover:text-secondary"
                      onClick={clearPending}
                    >
                      {t('Start over')}
                    </Button>
                  </p>
                )}
              </form>
            )}
          </div>
          {archived.length > 0 && (
            <div className="grid gap-0.5 border-t border-line-control p-1.5">
              <div className={clsx(sectionTitleClass, 'px-2 py-1')}>{t('Archived projects')}</div>
              {archived.map((project) => (
                <div
                  key={project.id}
                  className="flex h-8 items-center gap-2 rounded-lg px-2 hover:bg-state-hover"
                >
                  <Archive className="size-3.5 shrink-0 text-tertiary" />
                  <span className="min-w-0 flex-1 truncate text-[13px] text-secondary">
                    {project.name}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-6 px-2 text-[12px]"
                    disabled={busy}
                    onClick={() => restore(project)}
                  >
                    {t('Restore')}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </PopoverContent>
      </Popover>
    </span>
  )
}
