import clsx from 'clsx'

import { taskMentionTargets } from '../../../app/workspace/code/taskDrop'
import { t } from '../../../i18n'
import { runtimeAllows } from '../../../lib/runtimeExecution'
import { DraftProjectMenu } from '../../code/CodeProjectPicker'
import { CodeSessionActions } from '../../code/CodeSessionActions'
import { toast } from '../../ui/toast'

import { clearAgentMenuRequest } from './agentMenuRequest'
import { AttachmentChips } from './composerAttachments'
import { ComposerEditor, ComposerSendControls, ComposerTools } from './composerControls'
import { BypassControlMenu, ComposerAttachmentMenu } from './composerMenus'
import { CredentialSelectorButton } from './CredentialSelectorButton'
import { ModelSelector } from './ModelSelector'
import { ProjectCheckoutControl } from './ProjectCheckoutControl'
import { AgentStatusBanner, ReadOnlyConversationNotice } from './ReadOnlyNotice'
import { RuntimeSelector } from './RuntimeSelector'
import { useComposer } from './useComposer.ts'

import type { ComposerProps } from './composerProps.ts'

export function Composer(props: ComposerProps) {
  const composer = useComposer(props)
  const {
    onStop,
    runtimeState,
    executing,
    readOnly,
    readOnlyNotice,
    activitySource,
    slackThread,
    credentialSelector,
    setupAction,
    runtimeControl,
    modelSession,
    newConversationModelControl,
    bypassControl,
    sidebar,
    onImportSession,
    mentionScope,
    code,
    preferences,
    streaming,
    runtimeSendBlock,
    runtimeCanCancel,
    modelControl,
    hero,
    agentSendBlock,
    agentMenuOpen,
    setAgentMenuOpen,
    agentMenuRequested,
    switchAgent,
    state,
    fileBlock,
    mentions,
    slash,
    actions,
    filePaths,
    isEmpty,
    stash,
    sendDisabled,
  } = composer

  const runtimePicker = (
    <>
      {runtimeControl && !runtimeControl.offlineAgent && (
        <RuntimeSelector
          {...runtimeControl}
          compactProvider={Boolean(code)}
          menuOpen={agentMenuOpen || agentMenuRequested}
          onMenuOpenChange={(open) => {
            setAgentMenuOpen(open)
            if (!open) clearAgentMenuRequest()
          }}
          hero={hero}
        />
      )}
      {code?.openHistory && runtimeControl && !readOnly && (
        <CodeSessionActions
          key={runtimeControl.sessionId}
          runtime={runtimeControl}
          execution={runtimeState}
          busy={executing}
          edit={() => state.ref.current?.focus()}
          choose={() => setAgentMenuOpen(true)}
          models={
            modelSession && !modelSession.lockedHint && modelControl.data?.status !== 'unsupported'
              ? () => modelControl.setOpen(true)
              : undefined
          }
        />
      )}
    </>
  )
  const connectionTools = (
    <>
      {setupAction}
      {credentialSelector && (
        <CredentialSelectorButton {...credentialSelector} hero={hero} personalIdentity />
      )}
    </>
  )
  const teamId = mentionScope?.teamId
  const registerContextBar = code?.registerContextBar

  return (
    <div
      data-task-composer={(Boolean(mentionScope) && !readOnly) || undefined}
      ref={(element) => {
        if (element && mentionScope && !readOnly)
          taskMentionTargets.set(element, (key) => {
            if (!state.composingRef.current && !mentions.dropTask(key))
              toast.error(t('Choose another accessible task to mention.'))
          })
      }}
      data-plain-prompt-links={(code && preferences.links === 'plain') || undefined}
      className={clsx(
        // Its width and side clearance are the ChatColumn's it sits in. Docked, its bottom gap
        // matches the content card's own (`pb-2` on the main pane) so the two columns end on the
        // same line. The hero always keeps room for the agent-status banner above the greeting.
        hero ? !code && 'pt-5' : code || sidebar ? 'pb-2' : 'pb-3',
      )}
    >
      <div className="bc-container relative w-full">
        {!readOnly && runtimeControl && (
          <AgentStatusBanner control={runtimeControl} hero={hero} onSwitchAgent={switchAgent} />
        )}
        <div className="bc-shell">
          <div
            className={clsx(
              'bc-card relative composer-surface',
              hero ? 'px-4 pt-3.5 pb-2.5' : 'px-3.5 pt-3 pb-2',
            )}
          >
            {mentions.ui}
            {slash.ui}
            {fileBlock && (
              <p role="status" className="mb-2 text-xs text-secondary">
                {fileBlock}
              </p>
            )}
            {filePaths.length > 0 && (
              <AttachmentChips
                filePaths={filePaths}
                folderPaths={state.folderPaths}
                imageThumbs={state.imageThumbs}
                onRemove={state.removeAttachment}
              />
            )}
            {readOnly ? (
              <ReadOnlyConversationNotice
                activitySource={activitySource}
                slackThread={slackThread}
                action={readOnlyNotice?.action}
                secondary={readOnlyNotice?.secondary}
              />
            ) : (
              <ComposerEditor
                hero={hero}
                streaming={streaming}
                hasEditorContent={state.hasEditorContent}
                canCompleteSuggestion={state.canCompleteSuggestion}
                displayedPlaceholder={state.displayedPlaceholder}
                placeholderRef={state.placeholderRef}
                editorRef={state.ref}
                onInput={() => {
                  state.syncEmpty()
                  mentions.onInput()
                  slash.onInput()
                }}
                onKeyDown={(e) => {
                  if (!slash.onKeyDown(e) && !mentions.onKeyDown(e)) actions.onKeyDown(e)
                }}
                onPaste={actions.onPaste}
                onCompositionStart={state.onCompositionStart}
                onCompositionEnd={() => {
                  state.onCompositionEnd()
                  mentions.onInput()
                  slash.onInput()
                }}
              />
            )}
            <div
              className="@container flex items-start gap-1 mt-1 min-w-0 @[320px]:gap-2"
              data-read-only={readOnly || undefined}
            >
              {!readOnly && (
                <ComposerTools>
                  <ComposerAttachmentMenu
                    stash={stash}
                    open={state.attachmentMenuOpen}
                    onOpenChange={state.setAttachmentMenuOpen}
                    readOnly={readOnly}
                    hero={hero}
                    localSessionsBySource={state.localSessionsBySource}
                    localSessionsLoading={state.localSessionsLoading}
                    localSessionsError={state.localSessionsError}
                    onOpenSource={actions.ensureLocalSessions}
                    onAttachSession={actions.attachSession}
                    onImportSession={onImportSession}
                    onSelectAttachment={actions.selectAttachment}
                    onSelectFolderAttachment={actions.selectFolderAttachment}
                  />
                  {code && runtimePicker}
                  {props.codeTools}
                  {!code && bypassControl && (
                    <BypassControlMenu bypassControl={bypassControl} hero={hero} />
                  )}
                </ComposerTools>
              )}
              {!readOnly &&
                (modelSession ? (
                  <ModelSelector
                    control={modelControl}
                    disabled={readOnly || Boolean(modelSession.lockedHint)}
                    disabledHint={modelSession.lockedHint}
                    hero={hero}
                  />
                ) : (
                  newConversationModelControl
                ))}
              {(!readOnly || slackThread) && (
                <ComposerSendControls
                  runtimeCanCancel={runtimeCanCancel}
                  canSteer={
                    runtimeAllows(runtimeState, 'steer') && !runtimeAllows(runtimeState, 'reply')
                  }
                  executing={executing}
                  hero={hero}
                  readOnly={readOnly}
                  slackThread={slackThread}
                  hasQueueablePayload={!(isEmpty && filePaths.length === 0)}
                  sendDisabled={sendDisabled}
                  sendBlockedReason={fileBlock ?? agentSendBlock ?? runtimeSendBlock}
                  onConnectAgent={runtimeControl?.onConnectAgent}
                  queueFirst={Boolean(code) && executing && preferences.followUp === 'queue'}
                  onSubmit={() => actions.submit()}
                  onQueue={() => actions.submit('queue')}
                  onStop={onStop}
                  voice={
                    code && preferences.voice === 'off'
                      ? undefined
                      : { editor: state.ref, teamId: mentionScope?.teamId }
                  }
                />
              )}
            </div>
          </div>
          {!code &&
            (!readOnly || credentialSelector || runtimeControl?.onSelect) &&
            (setupAction ||
              credentialSelector ||
              (runtimeControl && !runtimeControl.offlineAgent)) && (
              <div className="chat-composer-setup flex min-w-0 flex-wrap items-center gap-1">
                {runtimePicker}
                <div className="flex-1" />
                {connectionTools}
              </div>
            )}
        </div>
        {code && (!readOnly || credentialSelector || runtimeControl?.onSelect) && (
          <div
            className="@container mt-1.5 flex min-w-0 items-center gap-0.5 text-[13px] text-secondary"
            data-code-context
          >
            {props.newChat && code.draft && teamId && (
              <>
                <DraftProjectMenu host={code} teamId={teamId} device />
                {code.project && <ProjectCheckoutControl teamId={teamId} project={code.project} />}
              </>
            )}
            {!props.newChat && code.workspace && (
              <div className="contents" ref={registerContextBar} />
            )}
            {readOnly && runtimePicker}
            {bypassControl && !readOnly && (
              <BypassControlMenu bypassControl={bypassControl} hero={hero} toolbar />
            )}
            <div className="ml-auto flex shrink-0 items-center gap-1">{connectionTools}</div>
          </div>
        )}
      </div>
    </div>
  )
}
