import { useQuery } from '@tanstack/react-query'
import { Check, ExternalLink, FolderOpen } from './icons'
import { useState } from 'react'
import { atlasErrorInfo } from '../../../host/atlas/error'
import { readAccountStorage, writeAccountStorage } from '../../app/accountStorage'
import { t } from '../../i18n'
import { workspaceBindingQueryKey, workspaceEditor } from '../../lib/projectWorkspace'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../ui/menu'
import { toast } from '../ui/toast'
import { useProjectComputers } from './useComputerLabel'
import type { WorkspaceBinding } from '../../lib/projectWorkspace'

export function CodeEditorMenu({
  teamId,
  sessionId,
  binding,
  path,
  compact,
  disabled,
}: {
  teamId: string
  sessionId: string
  binding: WorkspaceBinding
  path?: string
  compact?: boolean
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const { deviceId, ownerId } = binding.computer
  const host = useProjectComputers(teamId)?.find(
    (row) => row.deviceId === deviceId && (!row.ownerUserId || row.ownerUserId === ownerId),
  )
  const supported =
    !!host && host.platform === 'darwin' && host.access !== 'use' && host.allowLocalExec !== false
  const key = 'ngertiin.code.editor.v1.' + JSON.stringify([teamId, ownerId, deviceId])
  const choice = readAccountStorage(key)
  const editors = useQuery({
    queryKey: [...workspaceBindingQueryKey(teamId, sessionId, binding), 'applications'],
    queryFn: () => workspaceEditor(teamId, sessionId, binding),
    enabled: open && supported,
    staleTime: 30_000,
    retry: false,
  })

  if (!supported) return null
  const label = t('Open on {computer}', { computer: host.label })
  const launch = async (application: string) => {
    if (pending) return
    setPending(true)
    try {
      await workspaceEditor(teamId, sessionId, binding, application, path)
      if (application !== 'Finder') writeAccountStorage(key, application)
    } catch (error) {
      toast.error(atlasErrorInfo(error).message)
    } finally {
      setPending(false)
    }
  }

  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger
        disabled={pending || disabled || !host.online}
        title={disabled ? t('Save changes before opening this file in another editor.') : label}
        aria-label={label}
        className="flex min-w-0 shrink-0 items-center gap-1.5 rounded-md py-1 pr-1.5 text-xs text-secondary hover:bg-state-hover disabled:opacity-50"
      >
        <ExternalLink size={14} className="shrink-0" />
        {!compact && (
          <span className="truncate">
            {choice ? t('Open in {editor}', { editor: choice }) : t('Open in editor or Finder')}
          </span>
        )}
      </MenuTrigger>
      <MenuContent className="w-64" align="start">
        <div className="truncate px-2 py-1.5 text-xs text-tertiary">{label}</div>
        {editors.isError ? (
          <MenuItem onClick={() => void editors.refetch()}>
            {t('Cannot check editors. Retry')}
          </MenuItem>
        ) : !editors.data ? (
          <p role="status" className="px-2 py-1.5 text-xs">
            {t('Checking applications…')}
          </p>
        ) : (
          <>
            {[...editors.data.available]
              .sort((a, b) => Number(b === choice) - Number(a === choice))
              .map((app) => (
                <MenuItem
                  key={app}
                  onClick={() => void launch(app)}
                  icon={
                    app === 'Finder' ? (
                      <FolderOpen size={15} />
                    ) : app === choice ? (
                      <Check size={15} />
                    ) : (
                      <ExternalLink size={15} />
                    )
                  }
                >
                  {app === 'Finder' ? t('Reveal in Finder') : app}
                </MenuItem>
              ))}
            {!editors.data.available.length && (
              <p className="px-2 py-1.5 text-xs">
                {t('No supported applications on this Computer.')}
              </p>
            )}
            {editors.data.available.length > 1 && (
              <p className="px-2 py-1.5 text-xs text-tertiary">
                {t('Remembers your editor for this Computer.')}
              </p>
            )}
          </>
        )}
      </MenuContent>
    </Menu>
  )
}
