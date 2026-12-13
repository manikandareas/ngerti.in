import { useSyncExternalStore } from 'react'
import { t } from '../../../i18n'
import { discardWorkspaceAttachment } from '../../../workspace-attachment-store'
import { toastManager } from '../../ui/toast'
import { Button } from '../../ui/button'
import {
  failedUploads,
  observeFailedUploads,
  removeFailedUpload,
  uploadScope,
} from './codeUploadRetries'
import { fileNameFromPath } from './textUtils'

import type { PanelCtx } from './ctx'
import type { Tab } from './model'

export function FailedUploads({
  teamId,
  tab,
  sendInActive,
}: Pick<PanelCtx, 'teamId' | 'sendInActive'> & { tab: Tab }) {
  const key = uploadScope(teamId, tab)
  const rows = useSyncExternalStore(observeFailedUploads, () => failedUploads(key))

  if (!rows?.length) return null

  return (
    <div
      className="mb-2 max-h-36 overflow-auto rounded-lg border border-line-control bg-surface"
      role="status"
    >
      {rows.map((draft) => {
        const { text, filePaths, mentions, turnKind, questionId, mode } = draft
        const names = filePaths.map(fileNameFromPath).join(', ')
        const remove = () => {
          if (!removeFailedUpload(key, draft)) return false
          if (draft.toastId) toastManager.close(draft.toastId)

          return true
        }

        return (
          <div key={draft.id} className="flex items-center gap-2 px-3 py-2 text-xs">
            <div className="min-w-0 flex-1">
              <div className="truncate text-error" title={names}>
                {t('Upload failed')} · {names}
              </div>
              {text && (
                <div className="truncate text-secondary" title={text}>
                  {text}
                </div>
              )}
            </div>
            <Button
              variant="secondary"
              size="sm"
              disabled={tab.readOnly || tab.archived || !!tab.movingTo}
              onClick={() => {
                if (!failedUploads(key)?.includes(draft)) return
                if (sendInActive(text, filePaths, turnKind, questionId, mentions, mode)) remove()
              }}
            >
              {t('Retry')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                if (remove()) filePaths.forEach(discardWorkspaceAttachment)
              }}
            >
              {t('Discard')}
            </Button>
          </div>
        )
      })}
    </div>
  )
}
