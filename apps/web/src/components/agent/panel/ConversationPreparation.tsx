import { t } from '../../../i18n'
import { ChatColumn } from './ChatColumn'

import type { PanelConversationModel } from './usePanelConversation.ts'

export function ConversationPreparation({
  conversation,
}: {
  conversation: PanelConversationModel
}) {
  const {
    activeTab,
    isSidebarMode,
    retryingWorkspace,
    stoppingWorkspace,
    workspaceRetained,
    preparing,
    setupOperation,
    preparationState,
    stopUnconfirmed,
    stopPreparation,
    retryPreparation,
    showWorkspaceStatusBar,
  } = conversation

  if (!activeTab) return null

  return (
    <>
      {showWorkspaceStatusBar && activeTab.workspace && (
        <div style={{ paddingTop: 'var(--chat-titlebar-inset, 0px)' }}>
          <ChatColumn sidebar={isSidebarMode}>
            <div
              className="py-2 flex items-center gap-2 text-xs text-secondary"
              title={activeTab.workspace.path}
            >
              <span className="min-w-0 truncate" role="status">
                {workspaceRetained
                  ? t('Workspace retained')
                  : stopUnconfirmed
                    ? t('Stop requested · waiting for Computer')
                    : preparationState === 'preparing'
                      ? preparing?.current
                        ? t('Preparing: {name} ({current}/{total})', {
                            name: preparing.current,
                            current: preparing.completed + 1,
                            total: preparing.total,
                          })
                        : t('Preparing workspace…')
                      : preparationState === 'failed'
                        ? t('Workspace preparation failed')
                        : t('Workspace preparation stopped')}
                {preparationState === 'preparing' &&
                  setupOperation?.progress &&
                  !stopUnconfirmed &&
                  ` · ${Math.floor(setupOperation.progress.elapsedMs / 1000)}s`}
              </span>
              {preparationState === 'preparing' && !activeTab.readOnly && !activeTab.foreign && (
                <button
                  type="button"
                  className="shrink-0 rounded border border-line-control px-2 py-1 text-main"
                  disabled={stoppingWorkspace || stopUnconfirmed}
                  onClick={() => void stopPreparation()}
                >
                  {t('Stop preparation')}
                </button>
              )}
              {['preparing', 'failed', 'cancelled'].includes(preparationState ?? '') &&
                !stopUnconfirmed &&
                !activeTab.streaming &&
                !activeTab.readOnly &&
                !activeTab.foreign &&
                activeTab.messages.length === 1 &&
                activeTab.messages[0]?.role === 'user' && (
                  <button
                    type="button"
                    className="shrink-0 rounded border border-line-control px-2 py-1 text-main"
                    disabled={retryingWorkspace}
                    onClick={() => void retryPreparation()}
                  >
                    {preparationState === 'preparing'
                      ? t('Resume preparation')
                      : t('Retry preparation')}
                  </button>
                )}
            </div>
          </ChatColumn>
        </div>
      )}
    </>
  )
}
