import { useState, useLayoutEffect, useEffect } from 'react'

import { useCodeHost } from '../../../app/workspace/code/CodeContext'
import { useCodePreferences } from '../../../app/workspace/code/codePreferences'
import { receiveTaskFiles } from '../../../app/workspace/code/taskDrop'
import { t } from '../../../i18n'
import { runtimeAllows } from '../../../lib/runtimeExecution'
import { pathForFile } from '../../../workspace-attachments'
import { useCodeSessionCommands } from '../../code/codeSessionCommands'
import { toast } from '../../ui/toast'

import { useAgentMenuRequested } from './agentMenuRequest'
import { isImageAttachmentPath } from './attachments'
import { composerDraftKey, loadComposerDraft, saveComposerDraft } from './composerDrafts'
import { draftMentions, focusAtEnd, restoreEditorText } from './composerSerialize'
import { runtimeSendRefusal } from './queuedAutoSend'
import { runtimeControlSendBlock, shouldSwitchAgent } from './runtimeControlSignOut'
import { useComposerActions } from './useComposerActions'
import { useComposerDraft } from './useComposerDraft'
import { useComposerMentions } from './useComposerMentions'
import { useComposerSlashCommands } from './useComposerSlashCommands'
import { useComposerState } from './useComposerState'
import { useSessionConfig } from './useSessionConfig'

import type { ComposerSend } from './composerMentionChips'
import type { ComposerProps } from './composerProps.ts'
import type { ComposerTrigger } from './composerSelection'

export function useComposer({
  variant = 'compact',
  taskHome,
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
  modelSession: configuredSession,
  newConversationModelControl,
  bypassControl,
  pendingSeed,
  onSeedConsumed,
  autoFocus = false,
  sidebar = false,
  dropRegisterRef,
  draftKey,
  mentionScope,
  placeholder,
  promptSuggestion,
  recall,
  agentMenu,
}: ComposerProps) {
  const modelSession = runtimeControl?.value?.computerPending ? undefined : configuredSession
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
    // New Task offers editable examples below the field.
    hero: hero && !code && !taskHome,
    readOnly,
    streaming,
    autoFocus,
    promptSuggestion: code && preferences.suggestions === 'off' ? null : promptSuggestion,
    placeholder:
      placeholder ??
      (taskHome
        ? t('Tell me about your task…')
        : hero && code
          ? t('Describe your task…')
          : undefined),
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
  const { preserveCodeDraft, restoreFocus, recoverDraft } = useComposerDraft(
    state,
    readOnly ? undefined : draftKey,
    autoFocus && !readOnly,
  )
  const mentions = useComposerMentions(
    state.ref,
    state.syncEmpty,
    mentionScope,
    credentialSelector,
    code ? { commands: runtimeState?.commands } : undefined,
    state.dismissTrigger,
  )
  const sessionCommands = useCodeSessionCommands(runtimeControl, runtimeState, executing, readOnly)
  const slash = useComposerSlashCommands(
    state.ref,
    state.composingRef,
    state.syncEmpty,
    modelSession && !modelSession.lockedHint && modelControl.data?.status !== 'unsupported'
      ? () => modelControl.setOpen(true)
      : undefined,
    { commands: runtimeState?.commands, runtimeId: runtimeControl?.value?.id },
    sessionCommands,
    state.dismissTrigger,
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

  function openPicker(trigger: ComposerTrigger) {
    if (readOnly || state.composingRef.current) return
    restoreFocus()
    if (!state.insertTrigger(trigger)) return
    mentions.onInput(trigger !== '/')
    slash.onInput(trigger === '/')
  }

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
        actions.insertText(`\n${text}\n`, { appendToEnd: true })

        return true
      },
      send: (text: string) => onSend(text, [], [], executing ? { mode: 'queue' } : {}),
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

  const stashKey = code && draftKey ? `stash:${draftKey}` : undefined
  const saved = stashKey && state.attachmentMenuOpen ? loadComposerDraft(stashKey) : null
  const hasContent = !isEmpty || Boolean(filePaths.length)
  const stash =
    stashKey && (saved || hasContent)
      ? {
          label: saved
            ? hasContent
              ? t('Swap drafts')
              : t('Restore draft')
            : t('Save draft for later'),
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

  return {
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
    openPicker,
    actions,
    filePaths,
    isEmpty,
    stash,
    recoverDraft,
    sendDisabled,
  }
}
