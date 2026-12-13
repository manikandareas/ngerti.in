import type { AttachmentEntry } from './workspace-attachment-archive'

/** Selected Files remain available during draft editing, upload and recall. */
export const stagedWorkspaceAttachments = new Map<
  string,
  File | { name: string; entries: AttachmentEntry[] }
>()

export function discardWorkspaceAttachment(path: string) {
  stagedWorkspaceAttachments.delete(path)
}

export function pathForFile(file: File) {
  const path = `workspace-files/${crypto.randomUUID()}/${file.webkitRelativePath || file.name}`

  stagedWorkspaceAttachments.set(path, file)

  return path
}

export function pathForFolder(name: string, entries: AttachmentEntry[]) {
  const path = `workspace-folders/${crypto.randomUUID()}/${name}`

  stagedWorkspaceAttachments.set(path, { name, entries })

  return path
}
