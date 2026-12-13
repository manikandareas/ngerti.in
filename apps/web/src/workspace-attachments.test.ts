import { expect, spyOn, test } from 'bun:test'
import { strFromU8, unzipSync } from 'fflate'

import {
  captureWorkspaceFolderDrop,
  clearWorkspaceAttachments,
  workspaceAttachments,
} from './workspace-attachments.ts'
import { stageLocalSessionAttachment } from './workspace-local-sessions.ts'

const storage = 'https://storage.example.test/upload'
const team = '/_workspace/teams/team/file-transfers'

function fileEntry(name: string, data: string) {
  return {
    name,
    isFile: true,
    file: (accept: (file: File) => void) => accept(new File([data], name, { type: 'text/plain' })),
  }
}

function directory(name: string, ...pages: object[][]) {
  return {
    name,
    isDirectory: true,
    createReader: () => {
      let index = 0

      return { readEntries: (accept: (entries: object[]) => void) => accept(pages[index++] ?? []) }
    },
  }
}

test('direct upload checks the storage size limits before opening a transfer', async () => {
  const fetch = spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected storage call'))

  try {
    const oversize = new File([], 'too-large.bin')

    Object.defineProperty(oversize, 'size', { value: 100 * 1024 * 1024 + 1 })
    const file = workspaceAttachments.getPathForFile(oversize)

    await expect(workspaceAttachments.fileTransferUpload({ teamId: 'team', filePaths: [file] }))
      .rejects.toThrow('An attachment exceeds 100 MiB.')
    const paths = Array.from({ length: 6 }, (_, index) => {
      const file = new File([], `part-${index}.bin`)

      Object.defineProperty(file, 'size', { value: 100 * 1024 * 1024 })

      return workspaceAttachments.getPathForFile(file)
    })

    await expect(workspaceAttachments.fileTransferUpload({ teamId: 'team', filePaths: paths }))
      .rejects.toThrow('Attachments exceed 500 MiB.')
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    fetch.mockRestore()
    clearWorkspaceAttachments()
  }
})

test('the folder picker returns one attachment for all children of the selected folder', async () => {
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document')
  let connected = false
  const input = Object.assign(new EventTarget(), {
    files: ['Release/README.txt', 'Release/notes/details.txt'].map((relativePath) => {
      const file = new File(['Text'], relativePath.split('/').at(-1)!)

      return Object.defineProperty(file, 'webkitRelativePath', { value: relativePath })
    }),
    setAttribute: (attribute: string) => expect(attribute).toBe('webkitdirectory'),
    remove: () => { connected = false },
    click: () => {
      expect(connected).toBe(true)
      input.dispatchEvent(new Event('change'))
    },
  })

  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => input, body: { append: () => { connected = true } } },
  })
  try {
    const paths = await workspaceAttachments.selectLocalFolder()

    expect(connected).toBe(false)
    expect(paths).toHaveLength(1)
    expect(paths[0]).toEndWith('/Release')
    expect(await workspaceAttachments.attachmentDirectoryPaths(paths)).toEqual(paths)
  } finally {
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument)
    else Reflect.deleteProperty(globalThis, 'document')
    clearWorkspaceAttachments()
  }
})

test('one dropped folder becomes one attachment and one ZIP with the original structure', async () => {
  const content = 'Two actions\n'.repeat(30_000)
  const entry = directory('Release', [fileEntry('README.txt', 'Overview')], [
    directory('notes', [fileEntry('details.txt', content)]),
    fileEntry('.DS_Store', 'Finder metadata'),
  ])
  const transfer = {
    items: [{ webkitGetAsEntry: () => entry, getAsFile: () => null }],
  } as unknown as DataTransfer
  const paths = await captureWorkspaceFolderDrop(transfer)

  expect(paths).toHaveLength(1)
  expect(paths?.[0]).toEndWith('/Release')
  expect(await workspaceAttachments.attachmentDirectoryPaths(paths!)).toEqual(paths!)

  const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    if (input === team) {
      expect(JSON.parse(init?.body as string)).toMatchObject({ files: [
        { fileName: 'Release.zip', contentType: 'application/zip' },
      ] })

      return Response.json({ groupId: 'transfer', files: [{ uploadUrl: storage }] })
    }
    if (String(input) === storage) {
      expect(init?.method).toBe('PUT')
      const archive = unzipSync(new Uint8Array(await (init?.body as File).arrayBuffer()))

      expect(Object.keys(archive)).toEqual(['Release/README.txt', 'Release/notes/details.txt'])
      expect(strFromU8(archive['Release/README.txt']!)).toBe('Overview')
      expect(strFromU8(archive['Release/notes/details.txt']!)).toBe(content)

      return new Response(null, { status: 200 })
    }
    expect(input).toBe(team + '/transfer/finalize')

    return Response.json({ groupId: 'transfer', status: 'ready', files: [] })
  })

  try {
    const group = await workspaceAttachments.fileTransferUpload({ teamId: 'team', filePaths: paths! })

    expect(group).toMatchObject({ archive: true, archiveEntryCount: 2 })
    expect(fetch).toHaveBeenCalledTimes(3)
  } finally {
    fetch.mockRestore()
    clearWorkspaceAttachments()
  }
})

test('a repeated local session selection keeps one handle and loads the log on upload', async () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  let reads = 0
  const contents = '{"type":"user"}\n'

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { ngertiinDesktop: { localSessions: async () => { reads++;

 return new Blob([contents]) } } },
  })
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    if (input === team) return Response.json({ groupId: 'log', files: [{ uploadUrl: storage }] })
    if (String(input) === storage) {
      const file = init?.body as File

      expect(file.name).toBe('session.jsonl')
      expect(await file.text()).toBe(contents)

      return new Response(null, { status: 200 })
    }

    return Response.json({ groupId: 'log', status: 'ready', files: [] })
  })

  try {
    const session = { id: 'log', source: 'codex' as const, path: '/fixture/session.jsonl',
      title: 'Fixture', subtitle: '/fixture', updatedAt: '2026-11-21T00:00:00Z' }
    const path = stageLocalSessionAttachment(session)

    expect(stageLocalSessionAttachment(session)).toBe(path)
    expect(reads).toBe(0)
    await workspaceAttachments.fileTransferUpload({ teamId: 'team', filePaths: [path] })
    expect(reads).toBe(1)
  } finally {
    fetch.mockRestore()
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow)
    else Reflect.deleteProperty(globalThis, 'window')
    clearWorkspaceAttachments()
  }
})

test('Compose Web on localhost uploads to loopback storage', async () => {
  const originalLocation = Object.getOwnPropertyDescriptor(globalThis, 'location')

  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: new URL('http://localhost:3000'),
  })
  const uploadUrl = 'http://127.0.0.1:9000/upload'
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    if (input === team) return Response.json({ groupId: 'transfer', files: [{ uploadUrl }] })
    if (String(input) === uploadUrl) {
      expect(init).toMatchObject({ method: 'PUT', credentials: 'omit', redirect: 'error' })

      return new Response(null, { status: 200 })
    }
    expect(input).toBe(team + '/transfer/finalize')

    return Response.json({ groupId: 'transfer', status: 'ready', files: [] })
  })

  try {
    const path = workspaceAttachments.getPathForFile(new File(['Text'], 'note.txt'))

    await workspaceAttachments.fileTransferUpload({ teamId: 'team', filePaths: [path] })
    expect(fetch).toHaveBeenCalledTimes(3)
  } finally {
    fetch.mockRestore()
    if (originalLocation) Object.defineProperty(globalThis, 'location', originalLocation)
    else Reflect.deleteProperty(globalThis, 'location')
    clearWorkspaceAttachments()
  }
})
