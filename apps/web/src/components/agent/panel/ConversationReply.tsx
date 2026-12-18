import { runtimeIsExecuting, runtimeAllows } from '../../../lib/runtimeExecution'
import { WebsiteChatCards } from '../../../views/website/WebsiteCard'
import { WorkspaceRetention } from '../summary/WorkspaceRetention'

import { ChatColumn } from './ChatColumn'
import { Composer } from './Composer'
import { composerDraftKey } from './composerDrafts'
import { FailedUploads } from './FailedUploads'
import { DelayedPanelReveal } from './homeAnimation'
import { canStopTurn, waitingMessages } from './queuedAutoSend'
import { QueuedStrip } from './QueuedStrip'

import type { PanelConversationModel } from './usePanelConversation.ts'

export function ConversationReply({ conversation }: { conversation: PanelConversationModel }) {
  const {
    c,
    activeTab,
    conversationDropRef,
    focusComposerOnOpen,
    isSidebarMode,
    onPromptConsumed,
    pendingPromptReady,
    removeQueued,
    retractLatest,
    steerQueued,
    sendInActive,
    stopActive,
    teamId,
    visibleConversationCredentialSelector,
    runtimeControl,
    queuedApproval,
    readOnlyNotice,
    setComposer,
    retention,
    workspaceRetained,
    agentMenu,
    history,
    modelSession,
    inviteSessionId,
    bypassControl,
  } = conversation

  if (!activeTab) return null

  return (
    <div data-chat-composer ref={setComposer} className="col-start-1 row-start-2 z-10">
      <ChatColumn sidebar={isSidebarMode}>
        {teamId && <WebsiteChatCards teamId={teamId} sessionId={activeTab.sessionId} />}
        {activeTab.workspace?.projectId && !workspaceRetained && (
          <FailedUploads tab={activeTab} teamId={teamId} sendInActive={sendInActive} />
        )}
        {(waitingMessages(activeTab).length > 0 || activeTab.queueControl?.held) && (
          <QueuedStrip
            control={activeTab.queueControl}
            sessionId={activeTab.sessionId}
            teamId={teamId}
            items={waitingMessages(activeTab)}
            approval={queuedApproval}
            canSteer={runtimeAllows(activeTab.runtimeState, 'steer')}
            onRemove={(queuedId) => void removeQueued(activeTab.id, queuedId)}
            onSteer={(queuedId) => void steerQueued(activeTab.id, queuedId)}
          />
        )}
        {workspaceRetained && retention.data && teamId ? (
          <div className="pb-3">
            <WorkspaceRetention
              compact
              teamId={teamId}
              sessionId={activeTab.sessionId}
              retention={retention.data}
            />
          </div>
        ) : activeTab.messages.length === 0 ? (
          <DelayedPanelReveal>
            <Composer
              onSend={(text, filePaths, mentions, { mode } = {}) =>
                sendInActive(text, filePaths, undefined, undefined, mentions, mode)
              }
              onStop={stopActive}
              autoFocus={focusComposerOnOpen}
              runtimeState={activeTab.runtimeState}
              executing={runtimeIsExecuting(activeTab.runtimeState)}
              readOnly={activeTab.readOnly}
              readOnlyNotice={readOnlyNotice}
              activitySource={activeTab.activitySource}
              slackThread={activeTab.slackThread}
              credentialSelector={visibleConversationCredentialSelector}
              runtimeControl={runtimeControl}
              agentMenu={agentMenu}
              modelSession={modelSession}
              bypassControl={bypassControl}
              pendingSeed={pendingPromptReady}
              onSeedConsumed={onPromptConsumed}
              sidebar={isSidebarMode}
              dropRegisterRef={conversationDropRef}
              draftKey={composerDraftKey(teamId, c.composerDraftId ?? activeTab.sessionId)}
              recall={{ retract: retractLatest, history: [] }}
              mentionScope={teamId ? { teamId, sessionId: inviteSessionId } : undefined}
            />
          </DelayedPanelReveal>
        ) : (
          <>
            <Composer
              onSend={(text, filePaths, mentions, { mode } = {}) =>
                sendInActive(text, filePaths, undefined, undefined, mentions, mode)
              }
              onStop={stopActive}
              promptSuggestion={
                activeTab.streaming || runtimeIsExecuting(activeTab.runtimeState)
                  ? null
                  : activeTab.promptSuggestion
              }
              autoFocus={focusComposerOnOpen}
              runtimeState={activeTab.runtimeState}
              canStop={canStopTurn(activeTab)}
              readOnly={activeTab.readOnly}
              readOnlyNotice={readOnlyNotice}
              activitySource={activeTab.activitySource}
              slackThread={activeTab.slackThread}
              credentialSelector={visibleConversationCredentialSelector}
              runtimeControl={runtimeControl}
              agentMenu={agentMenu}
              modelSession={modelSession}
              bypassControl={bypassControl}
              pendingSeed={pendingPromptReady}
              onSeedConsumed={onPromptConsumed}
              sidebar={isSidebarMode}
              dropRegisterRef={conversationDropRef}
              draftKey={composerDraftKey(teamId, c.composerDraftId ?? activeTab.sessionId)}
              recall={{ retract: retractLatest, history }}
              mentionScope={teamId ? { teamId, sessionId: inviteSessionId } : undefined}
            />
          </>
        )}
      </ChatColumn>
    </div>
  )
}
