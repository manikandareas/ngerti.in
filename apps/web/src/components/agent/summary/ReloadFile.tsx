import { useState } from 'react'
import { AppAlertDialog } from '../../ui/alert-dialog'
import { Button } from '../../ui/button'
import { t } from '../../../i18n'
import type { WorkspaceFile } from '../../../lib/projectWorkspace'
import type { useWorkspaceFileEdit } from './useWorkspaceFileEdit'

export function ReloadFile({
  edit,
  reload,
  label,
}: {
  edit: ReturnType<typeof useWorkspaceFileEdit>
  reload: () => Promise<WorkspaceFile | undefined>
  label: string
}) {
  const [confirming, setConfirming] = useState(false)
  const refresh = () => edit.refresh(reload)

  return (
    <>
      <Button
        size="sm"
        disabled={edit.busy || !!edit.pending}
        onClick={() => {
          if (edit.dirty) setConfirming(true)
          else void refresh()
        }}
      >
        {label}
      </Button>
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
