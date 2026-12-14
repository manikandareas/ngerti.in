import {
  PREVIEW_TEXT_MAX_BYTES,
  PreviewTooLargeError,
  readCappedText,
} from '../host/fileTransfer/read-capped.ts'
import { readBoundedResponse } from '../host/fileTransfer/read.ts'
import { clearFailedUploads } from './components/agent/panel/codeUploadRetries.ts'
import { PDF_PREVIEW_BYTES_MAX } from './components/agent/panel/transferDownloads.ts'
import { zipWorkspaceAttachments } from './workspace-attachment-archive.ts'
import {
  pathForFile,
  pathForFolder,
  stagedWorkspaceAttachments as attachments,
} from './workspace-attachment-store.ts'
import { workspaceImagePreview } from './workspace-image-preview.ts'
import { request, workspaceDocumentSignal } from './workspace-request.ts'
import { workspaceAttachmentTransfers } from './workspace-transfer-queue.ts'
import type { FileTransferGroup } from './types/app-misc'
import type { AttachmentEntry } from './workspace-attachment-archive'

import { selectFiles } from './workspace-file-selection.ts'
import {
  transferPath,
  storageUrl,
  resolveFiles,
  fetchFile,
  localWorkspaceFileGroup,
  download,
  localWorkspaceFileUrl,
  workspaceFileUrl,
} from './workspace-file-download.ts'

export { pathForFile }

const pendingFiles = new Map<string, () => Promise<File>>()
const MAX_FILES_PER_TRANSFER = 20
const MAX_FILE_BYTES = 100 * 1024 * 1024
// Matches the transfer store's total size limit for a batch of files.
const MAX_TRANSFER_BYTES = 500 * 1024 * 1024

// Each draft owns its removal independently, while the File itself is immutable.
export function copyWorkspaceAttachment(path: string) {
  const entry = attachments.get(path)

  if (!entry) return path

  return entry instanceof File ? pathForFile(entry) : pathForFolder(entry.name, entry.entries)
}

export function clearWorkspaceAttachments() {
  clearFailedUploads()
  attachments.clear()
  pendingFiles.clear()
}

export function stageWorkspaceFile(id: string, name: string, read: () => Promise<File>) {
  const path = `workspace-files/${encodeURIComponent(id)}/${name}`

  pendingFiles.set(path, read)

  return path
}

export const workspaceAttachments = {
  selectLocalFile: () => selectFiles(),
  selectLocalFolder: () => selectFiles(true),
  getPathForFile: pathForFile,
  savePastedAttachments: async ({ files: pasted }) =>
    pasted.map(({ name, type, bytes }) => pathForFile(new File([bytes], name, { type }))),
  attachmentDirectoryPaths: async (paths) =>
    paths.filter((path) => {
      const attachment = attachments.get(path)

      return attachment !== undefined && !(attachment instanceof File)
    }),
  readImageAttachment: async (path) => {
    const file = attachments.get(path)

    if (!(file instanceof File) || !file.type.startsWith('image/')) return null

    const url = await workspaceImagePreview(file)

    return url ? { fileName: file.name, mediaType: file.type, url } : null
  },
  fileTransferUpload: ({ teamId, filePaths, label }) =>
    workspaceAttachmentTransfers.run(workspaceDocumentSignal(), async (signal) => {
      const selected: (File | { name: string; entries: AttachmentEntry[] })[] = []
      let pendingBytes = 0

      for (const path of filePaths) {
        signal.throwIfAborted()
        const read = pendingFiles.get(path)
        const entry = read ? await read() : attachments.get(path)

        signal.throwIfAborted()
        if (!entry) throw new Error('Select the attachment again before sending.')
        if (read && entry instanceof File) {
          pendingBytes += entry.size
          if (pendingBytes > MAX_TRANSFER_BYTES) throw new Error('Attachments exceed 500 MiB.')
        }
        selected.push(entry)
      }
      const entries = selected.flatMap((entry): AttachmentEntry[] =>
        entry instanceof File
          ? [{ file: entry, relativePath: entry.webkitRelativePath || entry.name }]
          : entry.entries,
      )

      if (!entries.length) throw new Error('No files to upload.')
      const folders = selected.filter((entry) => !(entry instanceof File))
      const archive =
        folders.length > 0 ||
        entries.length > MAX_FILES_PER_TRANSFER ||
        new Set(entries.map(({ relativePath }) => relativePath)).size !== entries.length
      const archiveName =
        (selected.length === 1 ? folders[0]?.name : undefined) ??
        label?.replace(/[\\/:*?"<>|]+/g, '_') ??
        'attachments'
      const upload = archive
        ? [await zipWorkspaceAttachments(entries, `${archiveName}.zip`, signal)]
        : entries.map(({ file }) => file)

      if (upload.some((file) => file.size > MAX_FILE_BYTES))
        throw new Error('An attachment exceeds 100 MiB.')
      if (upload.reduce((total, file) => total + file.size, 0) > MAX_TRANSFER_BYTES)
        throw new Error('Attachments exceed 500 MiB.')
      const path = transferPath(teamId)
      const group = await request<{ groupId: string; files: { uploadUrl: string }[] }>(
        path,
        'POST',
        {
          direction: 'upload',
          ...(label ? { label } : {}),
          files: upload.map((file) => ({
            fileName: file.name,
            ...(file.webkitRelativePath ? { relPath: file.webkitRelativePath } : {}),
            size: file.size,
            contentType: file.type || null,
          })),
        },
      )

      if (group.files.length !== upload.length)
        throw new Error('File storage returned an incomplete attachment list.')

      for (const [index, { uploadUrl }] of group.files.entries()) {
        signal.throwIfAborted()
        const file = upload[index]

        if (!file) throw new Error('File storage returned an unexpected attachment.')
        const response = await fetch(storageUrl(uploadUrl), {
          method: 'PUT',
          body: file,
          credentials: 'omit',
          redirect: 'error',
          signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
        })

        await response.body?.cancel().catch(() => {})
        if (!response.ok) throw new Error(`Could not upload ${file.name}.`)
      }
      const result = await request<FileTransferGroup>(
        `${path}/${encodeURIComponent(group.groupId)}/finalize`,
        'POST',
      )

      if (result.status !== 'ready') throw new Error('File storage could not confirm the upload.')

      return archive
        ? { ...result, archive: true as const, archiveEntryCount: entries.length }
        : result
    }),
  fileTransferResolve: resolveFiles,
  fileTransferListDownloads: ({ teamId, sessionId }) =>
    sessionId
      ? request(`/agent-sessions/${encodeURIComponent(sessionId)}${transferPath(teamId)}/downloads`)
      : Promise.resolve({ groups: [] }),
  fileTransferReadText: async (args) => {
    const group = await resolveFiles(args)
    const file = group.files.find(({ id }) => id === args.fileId)

    if (!file?.downloadUrl) throw new Error('File is not ready to preview.')

    const tooLarge = { tooLarge: true as const, fileName: file.fileName }

    if (file.size !== null && file.size > PREVIEW_TEXT_MAX_BYTES) return tooLarge

    const response = await fetchFile(args)

    if (!response.ok) throw new Error('Could not open the attachment.')
    try {
      return {
        text: await readCappedText(response, PREVIEW_TEXT_MAX_BYTES),
        fileName: file.fileName,
      }
    } catch (error) {
      if (error instanceof PreviewTooLargeError) return tooLarge
      throw error
    }
  },
  fileTransferReadOne: async (args) => {
    const maxBytes = Math.min(args.maxBytes, PDF_PREVIEW_BYTES_MAX)

    if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) return null

    try {
      return await readBoundedResponse(await fetchFile(args), maxBytes)
    } catch {
      return null
    }
  },
  fileTransferDownloadOne: async (args) => {
    if (args.groupId === localWorkspaceFileGroup) {
      download(localWorkspaceFileUrl(args.fileId, true), args.fileName)

      return { saved: true }
    }
    const group = await resolveFiles(args)
    const file = group.files.find(({ id }) => id === args.fileId)

    if (!file?.downloadUrl) return { saved: false }

    download(workspaceFileUrl(args), file.fileName)

    return { saved: true }
  },
  fileTransferDownloadAllZip: async (args) => {
    const group = await resolveFiles(args)

    if (!group.files.some((file) => file.status === 'ready')) return { saved: false }

    download(workspaceFileUrl(args, 'zip'), `${args.zipName}.zip`)

    return { saved: true }
  },
} satisfies Partial<Window['api']>

export {
  localWorkspaceFileGroup,
  localWorkspaceFileUrl,
  workspaceFileUrl,
} from './workspace-file-download.ts'
export { captureWorkspaceFolderDrop } from './workspace-file-selection.ts'
