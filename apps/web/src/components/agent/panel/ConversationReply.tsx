import { useState } from 'react'

import { useCodeHost } from '../../../app/workspace/code/CodeContext'
import { runtimeIsExecuting, runtimeAllows } from '../../../lib/runtimeExecution'
import { WorkspaceRetention } from '../summary/WorkspaceRetention'

import { ChatColumn } from './ChatColumn'
import { Composer } from './Composer'
import { composerDraftKey } from './composerDrafts'
import { FailedUploads } from './FailedUploads'
import { DelayedPanelReveal } from './homeAnimation'
import { canStopTurn, waitingMessages } from './queuedAutoSend'
import { QueuedStrip } from './QueuedStrip'

import type { AgentPromptSeed } from './model'
import type { PanelConversationModel } from './usePanelConversation.ts'

function useReturnedDraft({
  activeTab,
  onPromptConsumed: consumePrompt,
  pendingPromptReady: prompt,
  removeQueued,
}: PanelConversationModel) {
  const [returned, setReturned] = useState<{ sessionId: string; seed: AgentPromptSeed }>()

  const restoring = activeTab && returned?.sessionId === activeTab.sessionId
  const pendingPromptReady = restoring ? returned.seed : prompt
  const onPromptConsumed = restoring ? () => setReturned(undefined) : consumePrompt
  const takeBack = async (queuedId: string) => {
    if (!activeTab) return
    const seed = await removeQueued(activeTab.id, queuedId)

    if (seed) setReturned({ sessionId: activeTab.sessionId, seed })
  }

  return { pendingPromptReady, onPromptConsumed, takeBack }
}

export function ConversationReply({ conversation }: { conversation: PanelConversationModel }) {
  const {
    c,
    activeTab,
    conversationDropRef,
    focusComposerOnOpen,
    isSidebarMode,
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

  const { pendingPromptReady, onPromptConsumed, takeBack } = useReturnedDraft(conversation)
  const code = useCodeHost()

  if (!activeTab) return null

  return (
    <div data-chat-composer ref={setComposer} className="col-start-1 row-start-2 z-10">
      <ChatColumn
        sidebar={isSidebarMode}
        className={code ? undefined : '@[560px]/chat-pane:px-[3.125rem]'}
      >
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
            onRemove={(queuedId) => void takeBack(queuedId)}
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
              variant="bot"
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
              variant="bot"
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
