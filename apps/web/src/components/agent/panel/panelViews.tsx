import clsx from 'clsx'
import { api } from '../../../api'
import { cardAsides } from '../../../views/inbox/dismissQuestion'
import { cardAnswers } from '../../../views/inbox/useInbox'
import { PermissionResumeContext } from '../permissionResumeContext'
import { ConnectCardContext } from './connectCardContext'
import { Conversation } from './Conversation'
import { ConversationPlaceholder } from './ConversationPlaceholder'
import { AuthorizationActionContext } from './parts'
import { cardReplyId } from './replyTarget'
import { TurnSwitchAgentContext } from './turnFailureActions'
import { TurnRetryContext } from './turnRetryContext'

import { usePanelConversation } from './usePanelConversation.ts'
import { ConversationPreparation } from './ConversationPreparation'
import { ConversationReply } from './ConversationReply'

// The home page lives next door; re-exported so call sites keep one import.
export { PanelHomePage } from './panelHomeView'

export function PanelConversationPage(props: Parameters<typeof usePanelConversation>[0]) {
  const conversation = usePanelConversation(props)
  const {
    c,
    activePlanCanAct,
    activeTab,
    authorizationContextValue,
    dockCurrentSession,
    onDockToSidebar,
    handleMessageFeedback,
    isSidebarMode,
    isTeamAdmin,
    loadEarlierMessages,
    onOpenNgertiinLink,
    onOpenAgentSettings,
    resumePermissionTurn,
    sendInActive,
    stopActive,
    switchingConversation,
    teamId,
    url,
    variant,
    visibleConversationCredentialSelector,
    questions,
    composer,
    turnSwitch,
    canReply,
    shownTab,
    turnRetry,
    approvePlan,
    rejectPlan,
    editMessage,
    showWorkspaceStatusBar,
  } = conversation

  return activeTab && !switchingConversation ? (
    // Keyed: nothing one chat's views hold carries into the next.
    <div key={activeTab.sessionId} className="flex min-h-0 flex-1">
      <PermissionResumeContext.Provider value={resumePermissionTurn}>
        <AuthorizationActionContext.Provider value={authorizationContextValue}>
          <div
            className={clsx(
              'relative grid min-h-0 flex-1 grid-cols-1',
              c.hideTranscript ? 'grid-rows-[0_auto]' : 'grid-rows-[1fr_auto]',
            )}
          >
            {/* Keep the transcript above the composer as its height changes. */}
            <div
              data-chat-transcript
              className={clsx(
                'col-start-1 row-start-1 flex min-h-0 flex-col overflow-hidden',
                c.hideTranscript && 'hidden',
              )}
            >
              <ConversationPreparation conversation={conversation} />
              <ConnectCardContext.Provider
                value={{
                  credentials: activeTab.readOnly
                    ? undefined
                    : visibleConversationCredentialSelector,
                  send: (text, card) =>
                    sendInActive(text, [], undefined, card && cardReplyId(card, questions)),
                  answer: canReply
                    ? cardAnswers(teamId, activeTab.sessionId, questions)
                    : undefined,
                  // Offered only on a card that can be answered, so `answer` already gates it.
                  ...cardAsides(teamId, activeTab, questions),
                  // Only the owner provides a secret; it lands on their runtime.
                  saveSecret:
                    activeTab.readOnly || activeTab.foreign
                      ? undefined
                      : async (name, value) =>
                          (await api.agentSaveSecret(activeTab.sessionId, name, value, teamId))
                            .path,
                  openQuestions: c.openQuestions,
                  onLinkClick: onOpenNgertiinLink,
                }}
              >
                <TurnSwitchAgentContext.Provider value={turnSwitch}>
                  <TurnRetryContext.Provider value={turnRetry}>
                    <div
                      className={clsx(
                        'flex min-h-0 flex-1 flex-col',
                        showWorkspaceStatusBar && '[--chat-titlebar-inset:0px]',
                      )}
                    >
                      <Conversation
                        tab={shownTab ?? activeTab}
                        visible={c.visible && c.showingConversationPage}
                        teamId={teamId}
                        isTeamAdmin={isTeamAdmin}
                        currentUrl={url}
                        sidebar={isSidebarMode}
                        composer={composer}
                        onLoadEarlier={() => void loadEarlierMessages(activeTab.id)}
                        onMessageFeedback={handleMessageFeedback}
                        // Only show docking where a sidebar host exists.
                        onDockToSidebar={
                          variant === 'page' && onDockToSidebar ? dockCurrentSession : undefined
                        }
                        onStop={stopActive}
                        onApprovePlan={approvePlan}
                        onRejectPlan={rejectPlan}
                        activePlanCanAct={activePlanCanAct}
                        onOpenNgertiinLink={onOpenNgertiinLink}
                        onOpenAgentSettings={onOpenAgentSettings}
                        onEditMessage={editMessage}
                      />
                    </div>
                  </TurnRetryContext.Provider>
                </TurnSwitchAgentContext.Provider>
              </ConnectCardContext.Provider>
            </div>
            <ConversationReply conversation={conversation} />
          </div>
        </AuthorizationActionContext.Provider>
      </PermissionResumeContext.Provider>
    </div>
  ) : (
    <ConversationPlaceholder
      unavailable={c.openingConversation?.unavailable === true}
      onNewChat={c.startNewChat}
    />
  )
}
