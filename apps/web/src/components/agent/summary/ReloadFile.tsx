import { useState } from 'react'

import { t } from '../../../i18n'
import { RefreshCw } from '../../code/icons'
import { AppAlertDialog } from '../../ui/alert-dialog'
import { Button } from '../../ui/button'
import { IconButton } from '../../ui/icon-button'

import type { useWorkspaceFileEdit } from './useWorkspaceFileEdit'
import type { WorkspaceFile } from '../../../lib/projectWorkspace'
import type { ReactNode } from 'react'

export function ReloadFile({
  edit,
  reload,
  label,
  compact,
  render,
}: {
  edit: ReturnType<typeof useWorkspaceFileEdit>
  reload: () => Promise<WorkspaceFile | undefined>
  label: string
  compact?: boolean
  render?: (request: () => void, disabled: boolean) => ReactNode
}) {
  const [confirming, setConfirming] = useState(false)
  const refresh = () => edit.refresh(reload)

  const disabled = edit.busy || Boolean(edit.pending)
  const requestReload = () => {
    if (edit.dirty) setConfirming(true)
    else void refresh()
  }

  return (
    <>
      {render ? (
        render(requestReload, disabled)
      ) : compact ? (
        <IconButton
          icon={<RefreshCw />}
          label={label}
          disabled={disabled}
          onClick={requestReload}
        />
      ) : (
        <Button size="sm" variant="secondary" disabled={disabled} onClick={requestReload}>
          {label}
        </Button>
      )}
      {confirming && (
        <AppAlertDialog
          open
          destructive
          title={t('Reload file?')}
          description={t('Reloading replaces unsaved changes with the version on disk.')}
          confirmLabel={t('Discard and reload')}
          onConfirm={refresh}
          onClose={() => setConfirming(false)}
        />
      )}
    </>
  )
}
