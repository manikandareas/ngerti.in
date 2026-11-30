import type { AttachmentEntry } from './workspace-attachment-archive'

/** Selected Files remain available during draft editing, upload and recall. */
export const stagedWorkspaceAttachments = new Map<string, File | { name: string; entries: AttachmentEntry[] }>()

export function discardWorkspaceAttachment(path: string) {
  stagedWorkspaceAttachments.delete(path)
}
