import { workspaceErrorReason } from './workspace-error-reason.ts'
import { MAX_ARCHIVE_ENTRIES } from './workspace-attachment-archive.ts'
import {
  discardWorkspaceAttachment,
  pathForFile,
  pathForFolder,
} from './workspace-attachment-store.ts'
import { workspaceDocumentSignal } from './workspace-request.ts'
import type { AttachmentEntry } from './workspace-attachment-archive'

const folderMetadata = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini', '.localized', '__MACOSX'])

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

export function selectFiles(directory = false): Promise<string[]> {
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
