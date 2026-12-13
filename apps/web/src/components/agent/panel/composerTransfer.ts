import { insertChipIntoEditor } from './composerSerialize'
import { api } from '../../../api'
import { isAtlasUrl } from '../../../lib/atlasLinkMention'
import { pastesAsChip } from '../../../lib/pastedText'
import {
  captureWorkspaceFolderDrop,
  copyWorkspaceAttachment,
  workspaceAttachments,
} from '../../../workspace-attachments'
import { attachmentDragPaths } from './attachmentDrag'
import { pastePieces } from './composerPaste'
import { pastedTextChip } from './composerPastedText'

/**
 * The local paths a drop attaches. An attachment dragged from another chat is
 * already a local file, so its path is used as-is; read synchronously, since
 * the drop's data is gone once the event returns.
 */
export function dropAttachmentPaths(dt: DataTransfer): Promise<string[]> {
  const dragged = attachmentDragPaths(dt)

  if (dragged.length > 0) return Promise.resolve(dragged.map(copyWorkspaceAttachment))
  if (
    typeof window !== 'undefined' &&
    window.api?.getPathForFile === workspaceAttachments.getPathForFile
  ) {
    const folders = captureWorkspaceFolderDrop(dt)

    if (folders) return folders
  }

  return saveClipboardAttachments(dt)
}

export async function saveClipboardAttachments(data: DataTransfer): Promise<string[]> {
  // Real local paths (dropped/pasted Finder items) are used AS-IS, like the
  // file/folder picker. Only clipboard bytes with no local path (e.g. a pasted
  // screenshot) are written to a temp file. Routing real paths through
  // savePastedAttachments recursively copied them — instant for a small file,
  // but multi-second for a large dropped folder (e.g. ~/go).
  const directPaths = new Set<string>()
  const files: { name: string; type: string; bytes: ArrayBuffer }[] = []
  const clipboardFiles = Array.from(data.files)
  const itemFiles = Array.from(data.items)
    .filter((item) => item.kind === 'file')
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null)
  const allFiles = [...clipboardFiles, ...itemFiles].filter(
    (file, index, list) =>
      list.findIndex(
        (candidate) => candidate.name === file.name && candidate.size === file.size,
      ) === index,
  )

  for (const file of allFiles) {
    const filePath = api.getPathForFile(file)

    if (filePath) {
      directPaths.add(filePath)
      continue
    }
    files.push({
      name: file.name || `pasted-${String(files.length + 1)}`,
      type: file.type,
      bytes: await file.arrayBuffer(),
    })
  }

  const savedFromBytes =
    files.length > 0 ? await api.savePastedAttachments({ paths: [], files }) : []

  return [...directPaths, ...savedFromBytes]
}

export function handleComposerPasteText(
  el: HTMLDivElement,
  raw: string,
  insertMention: (url: string) => void,
) {
  if (pastesAsChip(raw)) {
    insertChipIntoEditor(el, pastedTextChip(raw))

    return
  }
  if (el.closest('[data-plain-prompt-links]')) {
    document.execCommand('insertText', false, raw)

    return
  }
  for (const piece of pastePieces(raw, isAtlasUrl)) {
    if ('url' in piece) insertMention(piece.url)
    else document.execCommand('insertText', false, piece.text)
  }
}
