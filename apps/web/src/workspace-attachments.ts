import { workspaceErrorReason } from './workspace-error-reason.ts'
import {
  PREVIEW_TEXT_MAX_BYTES,
  PreviewTooLargeError,
  readCappedText,
} from '../host/fileTransfer/read-capped.ts'
import { readBoundedResponse } from '../host/fileTransfer/read.ts'

import { clearFailedUploads } from './components/agent/panel/codeUploadRetries.ts'
import { PDF_PREVIEW_BYTES_MAX } from './components/agent/panel/transferDownloads.ts'
import { MAX_ARCHIVE_ENTRIES, zipWorkspaceAttachments } from './workspace-attachment-archive.ts'
import {
  discardWorkspaceAttachment,
  stagedWorkspaceAttachments as attachments,
} from './workspace-attachment-store.ts'
import { workspaceImagePreview } from './workspace-image-preview.ts'
import { request, workspaceDocumentSignal } from './workspace-request.ts'
import { workspaceAttachmentTransfers } from './workspace-transfer-queue.ts'

import type { FileTransferGroup } from './types/app-misc'
import type { AttachmentEntry } from './workspace-attachment-archive'

const pendingFiles = new Map<string, () => Promise<File>>()
const MAX_FILES_PER_TRANSFER = 20
const MAX_FILE_BYTES = 100 * 1024 * 1024
// Matches the transfer store's total size limit for a batch of files.
const MAX_TRANSFER_BYTES = 500 * 1024 * 1024
const loopbackHosts = ['127.0.0.1', 'localhost']
const folderMetadata = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini', '.localized', '__MACOSX'])
const transferPath = (teamId: string) => `/teams/${encodeURIComponent(teamId)}/file-transfers`

export const localWorkspaceFileGroup = 'desktop-local'
export const localWorkspaceFileUrl = (fileId: string, download = false) =>
  `/_workspace/desktop-file-bytes/${encodeURIComponent(fileId)}${download ? '?download=1' : ''}`

export function pathForFile(file: File) {
  const path = `workspace-files/${crypto.randomUUID()}/${file.webkitRelativePath || file.name}`

  attachments.set(path, file)

  return path
}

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

function pathForFolder(name: string, entries: AttachmentEntry[]) {
  const path = `workspace-folders/${crypto.randomUUID()}/${name}`

  attachments.set(path, { name, entries })

  return path
}

function selectedPaths(files: File[], directory: boolean) {
  if (files.length > MAX_ARCHIVE_ENTRIES) throw new Error('Too many files to put in one ZIP.')
  if (!directory) return files.map(pathForFile)
  const folders = new Map<string, AttachmentEntry[]>()

  for (const file of files) {
    const relativePath = file.webkitRelativePath
    const parts = relativePath?.split('/') ?? []
    const root = parts[0]

    if (!root || parts.length < 2 || parts.slice(1).some((part) => folderMetadata.has(part)))
      continue
    const entries = folders.get(root) ?? []

    entries.push({ file, relativePath })
    folders.set(root, entries)
  }

  return Array.from(folders, ([name, entries]) => pathForFolder(name, entries))
}

function selectFiles(directory = false): Promise<string[]> {
  const picker = document.createElement('input')

  picker.type = 'file'
  picker.multiple = true
  if (directory) picker.setAttribute('webkitdirectory', '')
  picker.hidden = true

  return new Promise((resolve, reject) => {
    const signal = workspaceDocumentSignal()
    const cleanup = () => {
      picker.remove()
      signal.removeEventListener('abort', abort)
    }
    const abort = () => {
      cleanup()
      reject(workspaceErrorReason(signal.reason, true))
    }

    picker.addEventListener(
      'change',
      () => {
        try {
          signal.throwIfAborted()
          resolve(selectedPaths(Array.from(picker.files ?? []), directory))
        } catch (error) {
          reject(workspaceErrorReason(error))
        } finally {
          cleanup()
        }
      },
      { once: true },
    )
    picker.addEventListener(
      'cancel',
      () => {
        cleanup()
        resolve([])
      },
      { once: true },
    )
    try {
      signal.throwIfAborted()
      signal.addEventListener('abort', abort, { once: true })
      // Keep the native picker connected until WebKit delivers its selection.
      document.body.append(picker)
      picker.click()
    } catch (error) {
      cleanup()
      reject(workspaceErrorReason(error))
    }
  })
}

async function droppedFolderFiles(
  directory: FileSystemDirectoryEntry,
  limit: number,
  signal: AbortSignal,
) {
  const entries: AttachmentEntry[] = []

  async function visit(folder: FileSystemDirectoryEntry, prefix: string) {
    const reader = folder.createReader()

    for (;;) {
      signal.throwIfAborted()
      const page = await new Promise<FileSystemEntry[]>((resolve, reject) =>
        reader.readEntries(resolve, reject),
      )

      if (!page.length) break
      for (const entry of page) {
        signal.throwIfAborted()
        if (folderMetadata.has(entry.name)) continue
        const relativePath = `${prefix}/${entry.name}`

        if (entry.isDirectory) await visit(entry as FileSystemDirectoryEntry, relativePath)
        else if (entry.isFile) {
          if (entries.length >= limit) throw new Error('Too many files to put in one ZIP.')
          const file = await new Promise<File>((resolve, reject) =>
            (entry as FileSystemFileEntry).file(resolve, reject),
          )

          signal.throwIfAborted()
          entries.push({ file, relativePath })
        }
      }
    }
  }
  await visit(directory, directory.name)

  return entries
}

export function captureWorkspaceFolderDrop(data: DataTransfer) {
  const items = Array.from(data.items, (item) => ({
    entry: item.webkitGetAsEntry?.(),
    file: item.getAsFile(),
  }))

  if (!items.some(({ entry }) => entry?.isDirectory)) return null

  return (async () => {
    const signal = workspaceDocumentSignal()
    const paths: string[] = []
    let remaining = MAX_ARCHIVE_ENTRIES

    try {
      for (const { entry, file } of items) {
        signal.throwIfAborted()
        if (entry?.isDirectory) {
          const entries = await droppedFolderFiles(
            entry as FileSystemDirectoryEntry,
            remaining,
            signal,
          )

          remaining -= entries.length
          if (entries.length) paths.push(pathForFolder(entry.name, entries))
        } else if (file) {
          if (!remaining) throw new Error('Too many files to put in one ZIP.')
          remaining--
          paths.push(pathForFile(file))
        }
      }

      return paths
    } catch (error) {
      for (const path of paths) discardWorkspaceAttachment(path)
      throw error
    }
  })()
}

function storageUrl(value: string) {
  const url = new URL(value)
  const loopback =
    url.protocol === 'http:' &&
    loopbackHosts.includes(url.hostname) &&
    loopbackHosts.includes(location.hostname)

  if ((url.protocol !== 'https:' && !loopback) || url.username || url.password)
    throw new Error('Invalid file storage URL.')

  return url
}

type FileGroupScope = {
  teamId: string
  groupId: string
  sessionId?: string
  channelId?: string
}

function fileGroupPath({ teamId, groupId, sessionId, channelId }: FileGroupScope) {
  const id = encodeURIComponent(groupId)

  return channelId
    ? `/agent/conversations/${encodeURIComponent(channelId)}/attachments/${id}?teamId=${encodeURIComponent(teamId)}`
    : `${sessionId ? `/agent-sessions/${encodeURIComponent(sessionId)}` : ''}${transferPath(teamId)}/${id}/download`
}

export function workspaceFileUrl(
  args: FileGroupScope & { fileId?: string },
  mode?: 'preview' | 'zip' | 'html',
) {
  const [path, query] = fileGroupPath(args).split('?')
  const search = new URLSearchParams(query)

  if (args.fileId) search.set('fileId', args.fileId)
  if (mode) search.set('mode', mode)

  return `/_workspace/file-bytes${path}?${search}`
}

async function resolveFiles(args: FileGroupScope) {
  const group = await request<FileTransferGroup>(fileGroupPath(args))

  return {
    ...group,
    files: group.files.map((file) =>
      file.status === 'ready'
        ? { ...file, downloadUrl: workspaceFileUrl({ ...args, fileId: file.id }, 'preview') }
        : file,
    ),
  }
}

function fetchFile(args: FileGroupScope & { fileId: string }) {
  const url =
    args.groupId === localWorkspaceFileGroup
      ? localWorkspaceFileUrl(args.fileId)
      : workspaceFileUrl(args)

  return fetch(url, {
    credentials: 'same-origin',
    redirect: 'error',
    signal: AbortSignal.any([workspaceDocumentSignal(), AbortSignal.timeout(30_000)]),
  })
}

function download(url: string, fileName: string) {
  const link = document.createElement('a')

  link.href = url
  link.download = fileName
  link.referrerPolicy = 'no-referrer'
  link.click()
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
