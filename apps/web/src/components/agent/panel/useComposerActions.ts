import { useEffect } from 'react'
import { api } from '../../../api'
import { useStableCallback } from '../../../hooks/useStableCallback'
import { t } from '../../../i18n/index.ts'
import { workspaceDesktopBridge } from '../../../workspace-oauth'
import { toast } from '../../ui/toast'
import { insertImageRefs, insertMentionIntoEditor, insertTextIntoEditor } from './composerSerialize'
import {
  handleComposerPasteText,
  dropAttachmentPaths,
  saveClipboardAttachments,
} from './composerTransfer'
import { useCodeHost } from '../../../app/workspace/code/CodeContext'
import { useCodePreferences } from '../../../app/workspace/code/codePreferences'
import { useComposerRecall, textAroundCaret } from './useComposerRecall'
import { useComposerSeed } from './useComposerSeed'
import type { ComposerSend } from './composerMentionChips'
import type { ComposerRecall } from './composerRecall'
import { deleteChipOnKey } from './composerChipDelete'
import type { AgentPromptSeed } from './model'
import type { ComposerState } from './useComposerState'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'

export function useComposerActions(
  state: ComposerState,
  {
    readOnly,
    executing = false,
    sendBlocked = false,
    streaming,
    onSend,
    pendingSeed,
    onSeedConsumed,
    dropRegisterRef,
    recall,
  }: {
    readOnly: boolean
    executing?: boolean
    sendBlocked?: boolean
    streaming: boolean
    onSend: ComposerSend
    pendingSeed?: AgentPromptSeed | null
    onSeedConsumed?: () => void
    dropRegisterRef?: { current: ((dt: DataTransfer) => void) | null }
    recall?: ComposerRecall
  },
) {
  const code = useCodeHost()
  const preferences = useCodePreferences()
  const recalls = useComposerRecall(state, readOnly, recall)

  function clearDraft() {
    state.clearEditor()
    state.setFilePaths([])
    state.setFolderPaths(new Set())
    state.setImageThumbs({})
  }

  function insertMention(url: string, opts?: { appendToEnd?: boolean }) {
    const el = state.ref.current

    if (!el) return
    insertMentionIntoEditor(el, url, opts)
    state.syncEmpty()
  }

  // Stable, so the drop handler registered once still numbers new images
  // against the latest attachment list.
  const addFiles = useStableCallback((paths: string[]) => {
    const el = state.ref.current

    state.setFilePaths((prev) => Array.from(new Set([...prev, ...paths])))
    if (el && insertImageRefs(el, state.filePaths, paths)) state.syncEmpty()
  })

  function insertText(text: string, opts?: { appendToEnd?: boolean }) {
    const el = state.ref.current

    if (!el || !text) return
    insertTextIntoEditor(el, text, opts)
    state.syncEmpty()
  }

  useComposerSeed(state, {
    readOnly,
    sendBlocked,
    streaming,
    pendingSeed,
    onSend,
    onSeedConsumed,
    clearDraft,
    insertText,
    insertMention,
  })

  function submit(mode?: 'queue', advance = false) {
    if (readOnly || sendBlocked) return
    if (state.composingRef.current) return
    const v = state.readText().trim()

    if (!v && state.filePaths.length === 0) return
    // A send that reports false refused the draft before it went anywhere, so
    // the text, its attachments and its folder chips stay for another try.
    if (!onSend(v, state.filePaths, undefined, { mode })) return
    clearDraft()
    if (advance && code) window.requestAnimationFrame(code.advance)
  }

  async function selectFile() {
    if (readOnly) return
    try {
      const nextPaths = await api.selectLocalFile()

      addFiles(nextPaths)
    } catch {
      toast.error(t('Could not open file picker'))
    }
  }

  function selectAttachment() {
    state.setAttachmentMenuOpen(false)
    void selectFile()
  }

  async function selectFolder() {
    // Match selectFile: attachments can be picked while a turn streams and are
    // queued for the next send — don't silently no-op when streaming.
    if (readOnly) return
    try {
      const nextPaths = await api.selectLocalFolder()

      if (nextPaths.length === 0) return
      state.setFilePaths((prev) => Array.from(new Set([...prev, ...nextPaths])))
      state.setFolderPaths((prev) => new Set([...prev, ...nextPaths]))
    } catch (err) {
      toast.apiError(t('Could not open folder picker'), err)
    }
  }

  function selectFolderAttachment() {
    state.setAttachmentMenuOpen(false)
    void selectFolder()
  }

  function onKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    const native = e.nativeEvent as globalThis.KeyboardEvent & {
      keyCode?: number
    }
    const editable =
      !readOnly && !state.composingRef.current && !native.isComposing && native.keyCode !== 229

    // WebKitGTK's Edit menu can reach the native undo stack even when
    // Ctrl+Z has no binding. Keep the shortcut local to the focused editor.
    if (
      editable &&
      !e.defaultPrevented &&
      e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      e.key.toLowerCase() === 'z' &&
      workspaceDesktopBridge()?.platform === 'linux' &&
      e.currentTarget.ownerDocument.execCommand?.(e.shiftKey ? 'redo' : 'undo')
    ) {
      e.preventDefault()
      e.stopPropagation()

      return
    }
    if (
      code &&
      editable &&
      e.key === 'ArrowUp' &&
      (preferences.editQueue === 'alt-up'
        ? e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey
        : preferences.editQueue === 'mod-shift-up' &&
          e.shiftKey &&
          !e.altKey &&
          (e.metaKey || e.ctrlKey)) &&
      textAroundCaret(state.ref.current)?.[0] === ''
    ) {
      const edit = Array.from(
        e.currentTarget
          .closest('[data-chat-composer]')
          ?.querySelectorAll<HTMLButtonElement>('[data-edit-queue]') ?? [],
      ).at(-1)

      if (edit) {
        e.preventDefault()
        e.stopPropagation()
        edit.click()

        return
      }
    }
    if (recalls.onKeyDown(e)) return
    if (!state.composingRef.current && deleteChipOnKey(e)) return

    // Tab drops the whole suggestion in. It is an example prompt rather than a
    // prefix of what you were typing, so there is nothing to complete word by
    // word — and only while the box is still empty, or Tab would stop being the
    // key that leaves the composer.
    if (state.canCompleteSuggestion && e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault()
      insertText(state.suggestedPrompt, { appendToEnd: true })

      return
    }
    if (e.key === 'Enter' && !e.shiftKey && editable) {
      e.preventDefault()
      const opposite = Boolean(
        code && (preferences.send === 'enter' ? e.metaKey || e.ctrlKey : !(e.metaKey || e.ctrlKey)),
      )
      const queue = Boolean(code && executing && (preferences.followUp === 'queue') !== opposite)

      submit(queue ? 'queue' : undefined, opposite && !executing)
    }
  }

  // Append attachments and mark which are directories so the chip
  // shows a folder icon + "FOLDER" type instead of "FILE". Pickers set
  // folderPaths directly; pasted/dropped paths don't know their kind, so we ask
  // the main process to stat them.
  const attachPaths = useStableCallback((paths: string[]) => {
    if (paths.length === 0) return
    addFiles(paths)
    void api
      .attachmentDirectoryPaths(paths)
      .then((dirs) => {
        if (dirs.length > 0) state.setFolderPaths((prev) => new Set([...prev, ...dirs]))
      })
      .catch(() => {
        // Non-fatal — the attachment is still usable, just labeled as a file.
      })
  })

  // Publish an "attach these dropped files" handler so the panel-level drop zone
  // can route a drop here. A drop's DataTransfer is the same shape as
  // a paste's, so we reuse saveClipboardAttachments — local Finder drops carry a
  // path; anything else saves via bytes. Every attachment uploads through the
  // transfer store at send time. null while read-only so the panel no-ops.
  useEffect(() => {
    if (!dropRegisterRef) return
    const handler = readOnly
      ? null
      : (dt: DataTransfer) => {
          void dropAttachmentPaths(dt)
            .then(attachPaths)
            .catch((err: unknown) => {
              toast.apiError(t('Could not attach files'), err)
            })
        }

    dropRegisterRef.current = handler

    return () => {
      if (dropRegisterRef.current === handler) dropRegisterRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dropRegisterRef, readOnly])

  function onPaste(e: React.ClipboardEvent<HTMLDivElement>) {
    if (readOnly) {
      e.preventDefault()

      return
    }
    if (
      e.clipboardData.files.length > 0 ||
      Array.from(e.clipboardData.items).some((item) => item.kind === 'file')
    ) {
      e.preventDefault()
      void saveClipboardAttachments(e.clipboardData)
        .then(attachPaths)
        .catch((err: unknown) => {
          toast.apiError(t('Could not attach files'), err)
        })

      return
    }

    const raw = e.clipboardData.getData('text/plain')

    if (!raw) return
    e.preventDefault()
    if (state.ref.current) handleComposerPasteText(state.ref.current, raw, insertMention)
    state.syncEmpty()
  }

  return {
    addFiles,
    attachPaths,
    insertText,
    submit,
    selectAttachment,
    selectFolderAttachment,
    onKeyDown,
    onPaste,
  }
}
