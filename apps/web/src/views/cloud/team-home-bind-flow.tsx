import { forwardRef, useImperativeHandle, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { BindAccountDialog } from '../BindAccountDialog'

import type { BindMode } from './connector-actions'
import type { FocusedConnector } from './team-home-dialogs'
import type { AddIntegrationKey } from '../addIntegrationCatalog'

export type TeamHomeBindFlowHandle = {
  openIntegration: (key: AddIntegrationKey, mode?: BindMode) => void
}

export const TeamHomeBindFlow = forwardRef<
  TeamHomeBindFlowHandle,
  {
    teamId: string
    onOpenAgentChat?: (prompt: string) => void
    onOpenSettingsSection?: (section: string) => void
    onChanged: () => void
    onFocusConnector?: (detail: FocusedConnector) => void
    onDialogsClosed?: () => void
    addIntegrationOpen?: boolean
    onAddIntegrationOpenChange?: (open: boolean) => void
    slackBindRequested?: boolean
    onSlackBindHandled?: () => void
  }
>(function TeamHomeBindFlow({ teamId, onChanged, onDialogsClosed }, ref) {
  const [open, setOpen] = useState(false)

  useImperativeHandle(ref, () => ({
    openIntegration(key) {
      if (key === 'instabox') setOpen(true)
      else {
        toast.error(t('This connector has been retired. Open Marketplace to connect an app.'))
        onDialogsClosed?.()
      }
    },
  }))
  if (!open) return null

  return (
    <BindAccountDialog
      open
      teamId={teamId}
      initialProvider="instabox"
      onClose={() => {
        setOpen(false)
        onDialogsClosed?.()
      }}
      onBound={onChanged}
    />
  )
})
