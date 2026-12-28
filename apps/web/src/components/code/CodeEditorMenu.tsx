import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { atlasErrorInfo } from '../../../host/atlas/error'
import { readAccountStorage, writeAccountStorage } from '../../app/accountStorage'
import { useTeamComputer } from '../../hooks/useTeamComputers'
import { t } from '../../i18n'
import { workspaceBindingQueryKey, workspaceEditor } from '../../lib/projectWorkspace'
import { IconButton } from '../ui/icon-button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../ui/menu'
import { toast } from '../ui/toast'

import { Check, ExternalLink, FolderOpen, ChevronDown, VSCode } from './icons'

import type { WorkspaceBinding } from '../../lib/projectWorkspace'

const fileManager = (name: string) => ['Finder', 'File Explorer', 'Files'].includes(name)

export function CodeEditorMenu({
  teamId,
  sessionId,
  binding,
  path,
  compact,
  card,
  disabled,
}: {
  teamId: string
  sessionId: string
  binding: WorkspaceBinding
  path?: string
  compact?: boolean
  card?: boolean
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const { deviceId, ownerId } = binding.computer
  const host = useTeamComputer(teamId, binding.computer)
  const supported =
    host &&
    !host.box &&
    ['darwin', 'linux', 'win32', 'windows'].includes(host.platform) &&
    host.mode !== 'bridge' &&
    host.access !== 'use' &&
    host.allowLocalExec !== false
  const key = `ngertiin.code.editor.v1.${JSON.stringify([teamId, ownerId, deviceId])}`
  const preferred = readAccountStorage(key)
  const editors = useQuery({
    queryKey: [...workspaceBindingQueryKey(teamId, sessionId, binding), 'applications'],
    queryFn: () => workspaceEditor(teamId, sessionId, binding),
    enabled: (open || Boolean(card || compact)) && supported && Boolean(host?.online),
    staleTime: 30_000,
    retry: false,
  })

  if (!supported) return null
  const available = editors.data?.available
  const choice =
    (preferred && (!available || available.includes(preferred)) ? preferred : undefined) ??
    available?.find((item) => item === 'Visual Studio Code') ??
    available?.find((item) => !fileManager(item))
  const vscode = choice === 'Visual Studio Code'
  const label = t('Open on {computer}', { computer: host.label })
  const launch = async (application: string) => {
    if (pending) return
    setPending(true)
    try {
      await workspaceEditor(teamId, sessionId, binding, application, path)
      if (!fileManager(application)) writeAccountStorage(key, application)
    } catch (error) {
      toast.error(atlasErrorInfo(error).message)
    } finally {
      setPending(false)
    }
  }

  return (
    <Menu open={open} onOpenChange={setOpen}>
      {compact && choice && (
        <IconButton
          label={
            disabled
              ? t('Save changes before opening this file in another editor.')
              : t('Open in {editor}', { editor: vscode ? 'VS Code' : choice })
          }
          icon={vscode ? <VSCode className="text-[#007acc]" /> : <ExternalLink />}
          disabled={pending || disabled || !host.online}
          onClick={() => void launch(choice)}
        />
      )}
      <MenuTrigger
        disabled={pending || disabled || !host.online}
        title={disabled ? t('Save changes before opening this file in another editor.') : label}
        aria-label={label}
        className={
          compact
            ? 'flex h-7 shrink-0 items-center rounded-md px-0.5 text-tertiary hover:bg-state-hover disabled:opacity-50'
            : card
              ? 'code-detail-row w-full disabled:opacity-50'
              : 'flex min-w-0 shrink-0 items-center gap-1.5 rounded-md py-1 pr-1.5 text-xs text-secondary hover:bg-state-hover disabled:opacity-50'
        }
      >
        {compact && choice ? (
          <ChevronDown size={12} />
        ) : vscode ? (
          <VSCode size={16} className="shrink-0 text-[#007acc]" />
        ) : (
          <ExternalLink size={card ? 16 : 14} className="shrink-0" />
        )}
        {!compact && (
          <span className="truncate">
            {choice
              ? t('Open in {editor}', { editor: vscode ? 'VS Code' : choice })
              : t('Open in an editor or file manager')}
          </span>
        )}
        {card && <ChevronDown className="ml-auto shrink-0" size={14} />}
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
                    fileManager(app) ? (
                      <FolderOpen size={15} />
                    ) : app === choice ? (
                      <Check size={15} />
                    ) : (
                      <ExternalLink size={15} />
                    )
                  }
                >
                  {app === 'Finder'
                    ? t('Reveal in Finder')
                    : fileManager(app)
                      ? t('Show in folder')
                      : app}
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
