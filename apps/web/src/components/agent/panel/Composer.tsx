import clsx from 'clsx'
import { pathForFile } from '../../../workspace-attachments'
import { composerDraftKey, loadComposerDraft, saveComposerDraft } from './composerDrafts'
import { draftMentions, focusAtEnd, restoreEditorText } from './composerSerialize'
import { isImageAttachmentPath } from './attachments'
import { toast } from '../../ui/toast'
import { t } from '../../../i18n'
import { useState, useLayoutEffect, useEffect } from 'react'

import { CodeSessionActions } from '../../code/CodeSessionActions'
import { receiveTaskFiles, taskMentionTargets } from '../../../app/workspace/code/taskDrop'
import { useCodeHost } from '../../../app/workspace/code/CodeContext'
import { useCodePreferences } from '../../../app/workspace/code/codePreferences'
import { runtimeAllows } from '../../../lib/runtimeExecution'

import { clearAgentMenuRequest, useAgentMenuRequested } from './agentMenuRequest'
import { AttachmentChips } from './composerAttachments'
import { ComposerEditor, ComposerSendControls, ComposerTools } from './composerControls'
import { BypassControlMenu, ComposerAttachmentMenu } from './composerMenus'
import { CredentialSelectorButton } from './CredentialSelectorButton'
import { ModelSelector } from './ModelSelector'
import { runtimeSendRefusal } from './queuedAutoSend'
import { AgentStatusBanner, ReadOnlyConversationNotice } from './ReadOnlyNotice'
import { runtimeControlSendBlock, shouldSwitchAgent } from './runtimeControlSignOut'
import { RuntimeSelector } from './RuntimeSelector'
import { useComposerActions } from './useComposerActions'
import { useComposerDraft } from './useComposerDraft'
import { useComposerMentions } from './useComposerMentions'
import { useComposerSlashCommands } from './useComposerSlashCommands'
import { useComposerState } from './useComposerState'
import { useSessionConfig } from './useSessionConfig'

import type { ComposerSend } from './composerMentionChips'
import type { ComposerRecall } from './composerRecall'
import type { CredentialSelectorControl } from './credentialSections'
import type { AgentPromptSeed } from './model'
import type { RuntimeControl } from './RuntimeSelector'
import type { ModelSession } from './useSessionConfig'
import type { ViewOnlyNotice } from './viewOnlyNotice'
import type { AgentConversation, AgentSlackThread, LocalAgentSessionInfo } from '../../../api'
import type { RuntimeExecution } from '../../../lib/runtimeExecution'
import type { ReactNode } from 'react'

export function Composer({
  variant = 'compact',
  newChat = false,
  launchBlock,
  onSend,
  onStop,
  canStop,
  runtimeState,
  executing = false,
  readOnly = false,
  readOnlyNotice,
  activitySource,
  slackThread,
  credentialSelector,
  setupAction,
  runtimeControl,
  modelSession,
  newConversationModelControl,
  draftModels,
  bypassControl,
  pendingSeed,
  onSeedConsumed,
  autoFocus = false,
  sidebar = false,
  dropRegisterRef,
  draftKey,
  onImportSession,
  mentionScope,
  placeholder,
  promptSuggestion,
  recall,
  agentMenu,
}: {
  variant?: 'compact' | 'hero'
  launchBlock?: string
  newChat?: boolean // a new chat fixes an unusable agent by picking another
  onSend: ComposerSend
  onStop: () => void
  /** Something is ahead of this person (canStopTurn); without it, what the runtime can cancel. */
  canStop?: boolean
  runtimeState?: RuntimeExecution
  executing?: boolean
  readOnly?: boolean
  /** While `readOnly`: the viewer's way on, beside the read-only copy. */
  readOnlyNotice?: ViewOnlyNotice
  activitySource?: AgentConversation['activitySource']
  slackThread?: AgentSlackThread | null
  credentialSelector?: CredentialSelectorControl
  setupAction?: ReactNode
  runtimeControl?: RuntimeControl
  modelSession?: ModelSession
  /** Model settings for a conversation that does not exist yet. */
  newConversationModelControl?: ReactNode
  draftModels?: import('../../../api/session-config-types').SessionConfigOption['options']
  /** Authorization-mode picker for this conversation (Auto Mode ↔ Bypass
   *  Permissions) — absent when the conversation has no session yet. */
  bypassControl?: { active: boolean | undefined; onSelect: (bypass: boolean) => void }
  pendingSeed?: AgentPromptSeed | null
  onSeedConsumed?: () => void
  autoFocus?: boolean
  /** Docked sidebar variant: matches the left content card's larger radius. */
  sidebar?: boolean
  // Panel-level drag-and-drop: the whole chat panel is the drop zone.
  // The composer publishes an "attach these dropped files" handler here so the
  // panel can route a drop to whichever composer is currently visible.
  dropRegisterRef?: { current: ((dt: DataTransfer) => void) | null }
  /** Where this composer's unsent text is kept; see composerDraftKey. */
  draftKey?: string
  /** Continue a local Claude Code / Codex session on the selected agent. Only
   *  the new-conversation composer has one; elsewhere the session list keeps
   *  attaching the log as a file. */
  onImportSession?: (session: LocalAgentSessionInfo) => void
  /** Turns on @teammate mentions; with a session, mentioned outsiders get an
   *  invite prompt after sending. */
  mentionScope?: Parameters<typeof useComposerMentions>[2]
  placeholder?: string
  promptSuggestion?: string | null
  recall?: ComposerRecall
  agentMenu?: [boolean, (open: boolean) => void] // the panel's, for a failed turn's Switch runtime
}) {
  // A transport never authorizes execution or a client-owned follow-up queue.
  const code = useCodeHost()
  const preferences = useCodePreferences()
  const streaming = false
  // Queued and sent later, not refused, unless it never will be (an outdated runtime): say why.
  const runtimeSendBlock = runtimeSendRefusal(runtimeState)
  const runtimeCanCancel = canStop ?? runtimeAllows(runtimeState, 'cancel')
  const modelControl = useSessionConfig(
    modelSession,
    runtimeState ? !runtimeAllows(runtimeState, 'send') : streaming,
  )
  const hero = variant === 'hero'
  const agentSendBlock = launchBlock ?? runtimeControlSendBlock(runtimeControl)
  const ownAgentMenu = useState(false) // the banner can open it
  const [agentMenuOpen, setAgentMenuOpen] = agentMenu ?? ownAgentMenu
  const agentMenuRequested = useAgentMenuRequested(runtimeControl?.sessionId)
  const switchAgent =
    newChat || shouldSwitchAgent(runtimeControl) ? () => setAgentMenuOpen(true) : undefined
  const state = useComposerState({
    // Code offers localized examples below the field. Keep the editable prompt stable.
    hero: hero && !code,
    readOnly,
    streaming,
    autoFocus,
    promptSuggestion: code && preferences.suggestions === 'off' ? null : promptSuggestion,
    placeholder: placeholder ?? (hero && code ? t('Describe your task…') : undefined),
  })

  const fileBlock =
    state.filePaths.length &&
    code?.fileDrop?.supported === false &&
    code.fileDrop.sessionId === runtimeControl?.sessionId
      ? t(
          'This Computer cannot receive files. Update it and refresh Usage and health, or remove the attachments.',
        )
      : undefined
  const sendBlocked =
    Boolean(fileBlock ?? runtimeSendBlock ?? agentSendBlock) || modelControl.saving
  const { preserveCodeDraft, restoreFocus } = useComposerDraft(
    state,
    readOnly ? undefined : draftKey,
    autoFocus && !readOnly,
  )
  const mentions = useComposerMentions(
    state.ref,
    state.syncEmpty,
    mentionScope,
    credentialSelector,
    code
      ? {
          models:
            modelControl.data?.options.find((row) => row.kind === 'model')?.options ?? draftModels,
          commands: runtimeState?.commands,
        }
      : undefined,
  )
  const slash = useComposerSlashCommands(
    state.ref,
    state.composingRef,
    state.syncEmpty,
    modelSession && !modelSession.lockedHint && modelControl.data?.status !== 'unsupported'
      ? () => modelControl.setOpen(true)
      : undefined,
    { commands: runtimeState?.commands, runtimeId: runtimeControl?.value?.id },
  )
  const send: ComposerSend = (text, paths, people, options) => {
    const sent = onSend(text, paths, people, { ...options, imageThumbs: state.imageThumbs })

    if (sent) preserveCodeDraft()

    return sent
  }
  const actions = useComposerActions(state, {
    executing,
    sendBlocked,
    readOnly,
    streaming,
    onSend: mentions.wrapSend(slash.wrapSend(modelControl.wrapSend(send))),
    pendingSeed,
    onSeedConsumed,
    dropRegisterRef,
    recall,
  })
  const { filePaths, isEmpty } = state

  useLayoutEffect(() => {
    const register = code?.registerEditor
    const sessionId = runtimeControl?.sessionId

    if (
      !register ||
      readOnly ||
      !state.ref.current ||
      !sessionId ||
      draftKey !== composerDraftKey(runtimeControl?.teamId, sessionId)
    )
      return
    const current = {
      sessionId,
      element: state.ref.current,
      restoreFocus,
      attach: (file: File, text: string) => {
        if (state.composingRef.current || !state.ref.current || filePaths.length >= 20) return false
        actions.addFiles([pathForFile(file)])
        actions.insertText('\n' + text + '\n', { appendToEnd: true })

        return true
      },
    }

    return register(current)
  })

  // Wait for the destination draft to restore its own attachments first.
  const activeSession = runtimeControl?.sessionId
  const dropKey =
    activeSession && code?.fileDrop?.sessionId === activeSession ? code.fileDrop.key : undefined

  useEffect(() => {
    if (
      !dropKey ||
      !activeSession ||
      readOnly ||
      draftKey !== composerDraftKey(runtimeControl?.teamId, activeSession)
    )
      return

    return receiveTaskFiles(dropKey, actions.attachPaths)
  }, [dropKey, readOnly, draftKey, runtimeControl?.teamId, activeSession, actions.attachPaths])

  const stashKey = code && draftKey ? 'stash:' + draftKey : undefined
  const saved = stashKey && state.attachmentMenuOpen ? loadComposerDraft(stashKey) : null
  const hasContent = !isEmpty || !!filePaths.length
  const stash =
    stashKey && (saved || hasContent)
      ? {
          label: saved
            ? hasContent
              ? t('Swap with stashed draft')
              : t('Restore stashed draft')
            : t('Stash draft'),
          run: () => {
            const el = state.ref.current

            if (!el || state.composingRef.current) return
            const current = {
              text: state.readText(),
              filePaths,
              folderPaths: [...state.folderPaths],
              mentions: draftMentions(el),
            }

            saveComposerDraft(stashKey, current)
            const stored = loadComposerDraft(stashKey)

            if (
              hasContent &&
              (stored?.text !== current.text ||
                JSON.stringify(stored.filePaths) !== JSON.stringify(filePaths))
            ) {
              toast.error(t('Could not stash this draft. Your message is still here.'))

              return
            }
            restoreEditorText(
              el,
              saved?.text ?? '',
              saved?.filePaths.filter(isImageAttachmentPath).length,
              saved?.mentions,
            )
            state.setFilePaths(saved?.filePaths ?? [])
            state.setFolderPaths(new Set(saved?.folderPaths ?? []))
            state.setImageThumbs({})
            state.syncEmpty()
            requestAnimationFrame(() => {
              if (el.isConnected) focusAtEnd(el)
            })
          },
        }
      : undefined

  const sendDisabled = sendBlocked || (isEmpty && filePaths.length === 0) || streaming || readOnly

  return (
    <div
      data-task-composer={(!!mentionScope && !readOnly) || undefined}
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
        hero ? 'pt-5' : sidebar ? 'pb-2' : 'pb-3',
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
                  {bypassControl && <BypassControlMenu bypassControl={bypassControl} hero={hero} />}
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
                  queueFirst={!!code && executing && preferences.followUp === 'queue'}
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
          {(!readOnly || credentialSelector || runtimeControl?.onSelect) &&
            (setupAction ||
              credentialSelector ||
              (runtimeControl && !runtimeControl.offlineAgent)) && (
              <div className="chat-composer-setup flex min-w-0 flex-wrap items-center gap-1">
                {runtimeControl && !runtimeControl.offlineAgent && (
                  <RuntimeSelector
                    {...runtimeControl}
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
                      modelSession &&
                      !modelSession.lockedHint &&
                      modelControl.data?.status !== 'unsupported'
                        ? () => modelControl.setOpen(true)
                        : undefined
                    }
                  />
                )}
                <div className="flex-1" />
                {setupAction}
                {credentialSelector && (
                  <CredentialSelectorButton {...credentialSelector} hero={hero} personalIdentity />
                )}
              </div>
            )}
        </div>
      </div>
    </div>
  )
}
