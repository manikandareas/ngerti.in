import { useEffect, useLayoutEffect, useRef } from 'react'

import { isImageAttachmentPath } from './attachments.ts'
import { isCodeDraftKey, loadComposerDraft, saveComposerDraft } from './composerDrafts.ts'
import { draftSelection, focusDraft } from './composerSelection.ts'
import { draftMentions, restoreEditorText } from './composerSerialize.ts'

import type { ComposerDraft } from './composerDrafts.ts'
import type { ComposerState } from './useComposerState'

const SAVE_DELAY_MS = 250

/** Keep the unsent text and attachments of each conversation's composer across switches and reloads. */
export function useComposerDraft(
  state: ComposerState,
  draftKey: string | undefined,
  autoFocus = false,
) {
  const {
    editListenerRef,
    filePaths,
    folderPaths,
    readText,
    ref,
    setFilePaths,
    setFolderPaths,
    syncEmpty,
  } = state
  const pending = useRef<{ key: string; draft: ComposerDraft } | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const restoredFiles = useRef<string[] | null>(null)
  const activeKey = useRef<string | undefined>(undefined)
  const selection = useRef<ComposerDraft['selection']>(undefined)
  const selectionDirty = useRef(false)
  const loadedOnce = useRef(false)

  function flush() {
    window.clearTimeout(timer.current)
    if (pending.current) {
      saveComposerDraft(pending.current.key, pending.current.draft)
      pending.current = null
      selectionDirty.current = false
    } else if (selectionDirty.current) {
      selectionDirty.current = false
      const key = activeKey.current

      if (key && ref.current) {
        const text = readText()
        const files = restoredFiles.current ?? filePaths

        if (text.trim() || files.length) {
          saveComposerDraft(key, {
            ...(selection.current ? { selection: selection.current } : {}),
            text,
            mentions: draftMentions(ref.current),
            filePaths: files,
            folderPaths: [...folderPaths],
          })
        }
      }
    }
  }

  function record() {
    const key = activeKey.current

    if (!key || !ref.current) return
    selectionDirty.current = false
    pending.current = {
      key,
      draft: {
        ...(selection.current ? { selection: selection.current } : {}),
        text: readText(),
        mentions: draftMentions(ref.current),
        filePaths: restoredFiles.current ?? filePaths,
        folderPaths: [...folderPaths],
      },
    }
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, SAVE_DELAY_MS)
  }

  useLayoutEffect(() => {
    editListenerRef.current = record
  })

  useEffect(() => {
    const el = ref.current

    if (!draftKey || !el) return
    const switched = loadedOnce.current
    const draft = loadComposerDraft(draftKey)

    selection.current = draft?.selection
    loadedOnce.current = true
    activeKey.current = draftKey
    if (switched || draft) {
      restoreEditorText(
        el,
        draft?.text ?? '',
        draft?.filePaths.filter(isImageAttachmentPath).length,
        draft?.mentions,
      )
      restoredFiles.current = draft?.filePaths.length ? draft.filePaths : null
      setFilePaths(draft?.filePaths ?? [])
      setFolderPaths(new Set(draft?.folderPaths ?? []))
      syncEmpty()
    }
    const rememberSelection = () => {
      if (!activeKey.current || el.ownerDocument.activeElement !== el) return
      const current = draftSelection(el)

      if (
        !current ||
        (current.focus === selection.current?.focus && current.anchor === selection.current.anchor)
      )
        return
      selection.current = current
      if (pending.current) pending.current.draft.selection = current
      else selectionDirty.current = true
    }

    el.ownerDocument?.addEventListener('selectionchange', rememberSelection)
    el.addEventListener?.('blur', flush)
    // A reload or a closed window never unmounts the composer, so it saves here too.
    window.addEventListener('pagehide', flush)

    return () => {
      el.ownerDocument?.removeEventListener('selectionchange', rememberSelection)
      el.removeEventListener?.('blur', flush)
      window.removeEventListener('pagehide', flush)
      flush()
      selection.current = undefined
      selectionDirty.current = false
      activeKey.current = undefined
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey])

  // Code can prepare the next draft before its pane becomes visible.
  const focusCodeDraft = Boolean(autoFocus && draftKey && isCodeDraftKey(draftKey))

  useEffect(() => {
    if (!autoFocus) return
    const saved = selection.current
    const frame = window.requestAnimationFrame(() => {
      const editor = ref.current

      if (!editor) return
      if (
        focusCodeDraft &&
        editor.closest('[data-task-composer]')?.contains(editor.ownerDocument.activeElement)
      )
        return
      focusDraft(editor, saved)
    })

    return () => window.cancelAnimationFrame(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey, focusCodeDraft])

  useEffect(() => {
    if (restoredFiles.current) {
      if (!restoredFiles.current.every((path) => filePaths.includes(path))) return
      restoredFiles.current = null
    }
    record()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filePaths, folderPaths])

  const preserveCodeDraft = () => {
    // A project turn may still fail its admission checks after the tab opens.
    if (!activeKey.current || !isCodeDraftKey(activeKey.current)) return
    record()
    flush()
    activeKey.current = undefined
  }

  return {
    preserveCodeDraft,
    restoreFocus: () => {
      if (ref.current) focusDraft(ref.current, selection.current)
    },
  }
}
