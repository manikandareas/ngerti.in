import { expect, spyOn, test } from 'bun:test'

import { workspaceAttachments } from './workspace-attachments.ts'
import { workspaceRuntimeFiles } from './workspace-runtime-files.ts'

test('Files scopes runtime requests and uses bounded same-origin media reads', async () => {
  const teamId = 'a'.repeat(24)
  const groupId = 'b'.repeat(24)
  const fileId = 'c'.repeat(24)
  const runtime = `/_workspace/teams/${teamId}/agent-runtimes/runtime/files`
  const bytes = `/_workspace/file-bytes/teams/${teamId}/file-transfers/${groupId}/download?fileId=${fileId}`
  const path = '/workspace/notes & slides.pdf'
  const query = new URLSearchParams({ sessionId: 'task', path })
  let cancelled = false
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (resource, init) => {
    if (resource === bytes) {
      expect(init?.credentials).toBe('same-origin')

      return new Response(
        new ReadableStream({
          cancel: () => {
            cancelled = true
          },
        }),
        {
          headers: { 'content-length': '1024' },
        },
      )
    }
    expect(new Headers(init?.headers).get('x-ngertiin-client')).toBe('workspace')
    if (resource === `${runtime}?${query}`) return Response.json({ entries: [], truncated: false })
    if (resource === `${runtime}/content?${query}`)
      return Response.json({ name: 'notes & slides.pdf', data: 'aGk=', size: 2 })
    expect(resource).toBe(`${runtime}/transfer`)
    expect(init?.method).toBe('POST')
    expect(JSON.parse(String(init?.body))).toEqual({ sessionId: 'task', path })

    return Response.json({
      groupId,
      fileId,
      fileName: 'notes & slides.pdf',
      size: 1024,
      url: 'https://signed.example',
    })
  })

  try {
    const args = [teamId, 'runtime', 'task', path] as const

    expect(await workspaceRuntimeFiles.atlasListRuntimeFiles(...args)).toEqual({
      entries: [],
      truncated: false,
    })
    expect(await workspaceRuntimeFiles.atlasReadLinkedFile(...args)).toMatchObject({
      data: 'aGk=',
      origin: 'agent',
    })
    expect(await workspaceRuntimeFiles.atlasTransferLinkedFile(...args)).toMatchObject({
      url: `${bytes}&mode=preview`,
      origin: 'agent',
    })
    expect(
      await workspaceAttachments.fileTransferReadOne({ teamId, groupId, fileId, maxBytes: 100 }),
    ).toBeNull()
    expect(cancelled).toBe(true)
  } finally {
    fetch.mockRestore()
  }
})

test('Open in browser uses an isolated tab on Web and a scoped file selection on Tauri', async () => {
  const teamId = 'a'.repeat(24)
  const groupId = 'b'.repeat(24)
  const fileId = 'c'.repeat(24)
  const args = [false, teamId, 'runtime', 'task', '/workspace/result.html'] as const
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (path, init) => {
    expect(path).toBe(`/_workspace/teams/${teamId}/agent-runtimes/runtime/files/transfer`)
    expect(init?.method).toBe('POST')

    return Response.json({ groupId, fileId, fileName: 'result.html', size: 66 })
  })
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const opened: string[] = []
  const native: unknown[] = []
  const tab = {
    opener: {},
    closed: false,
    close: () => {
      tab.closed = true
    },
    location: { replace: (url: string) => opened.push(url) },
  }

  try {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { open: () => tab } })
    await workspaceRuntimeFiles.atlasOpenHtmlFile(...args)
    expect(tab.opener).toBeNull()
    expect(opened).toEqual([
      `/_workspace/file-bytes/teams/${teamId}/file-transfers/${groupId}/download?fileId=${fileId}&mode=html`,
    ])
    fetch.mockImplementationOnce(async () => new Response(null, { status: 403 }))
    await expect(workspaceRuntimeFiles.atlasOpenHtmlFile(...args)).rejects.toThrow()
    expect(tab.closed).toBe(true)

    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        ngertiinDesktop: {
          openWorkspaceHtml: async (file: unknown) => {
            native.push(file)
          },
        },
      },
    })
    await workspaceRuntimeFiles.atlasOpenHtmlFile(...args)
    expect(native).toEqual([{ teamId, groupId, fileId }])
  } finally {
    fetch.mockRestore()
    if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow)
    else Reflect.deleteProperty(globalThis, 'window')
  }
})

test('Tauri linked files stay on the desktop and only a missing file falls back to the runtime', async () => {
  const fileId = '8c2c0ec2-7968-4c16-8909-04472abe4c98'
  const url = `/_workspace/desktop-file-bytes/${fileId}`
  const link = { href: '', download: '', referrerPolicy: '', click: () => {} }
  const native: [string, string][] = []
  const requests: string[] = []
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const oldDocument = Object.getOwnPropertyDescriptor(globalThis, 'document')
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (path) => {
    requests.push(String(path))
    if (path === url) return new Response(Uint8Array.of(37, 80, 68, 70))

    return Response.json({ name: 'missing locally.txt', size: 2, data: 'aGk=' })
  })

  try {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        ngertiinDesktop: {
          linkedWorkspaceFile: async (path: string, action: string) => {
            native.push([path, action])
            if (path.includes('missing')) return new Response(null, { status: 404 })
            if (path.includes('expired')) return new Response(null, { status: 401 })
            if (action === 'read')
              return Response.json({ name: 'draft.txt', data: 'ZmlsZQ==', size: 4 })
            if (action === 'openHtml') return Response.json({ opened: true })

            return Response.json({ fileId, fileName: 'slides.pdf', size: 4 })
          },
        },
      },
    })
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { createElement: () => link },
    })
    const scope = ['team', 'runtime', 'task'] as const

    expect(
      await workspaceRuntimeFiles.atlasReadLinkedFile(...scope, '/workspace/draft.txt'),
    ).toEqual({ name: 'draft.txt', data: 'ZmlsZQ==', size: 4, origin: 'this-computer' })
    const transfer = await workspaceRuntimeFiles.atlasTransferLinkedFile(
      ...scope,
      '/workspace/slides.pdf',
    )

    expect(transfer).toMatchObject({ url, origin: 'this-computer' })
    const file = { teamId: 'team', groupId: transfer.groupId, fileId }

    expect(await workspaceAttachments.fileTransferReadOne({ ...file, maxBytes: 4 })).toEqual(
      Uint8Array.of(37, 80, 68, 70),
    )
    expect(
      await workspaceAttachments.fileTransferDownloadOne({ ...file, fileName: 'slides.pdf' }),
    ).toEqual({ saved: true })
    expect(link.href).toBe(`${url}?download=1`)
    await workspaceRuntimeFiles.atlasOpenHtmlFile(true, ...scope, '/workspace/site/index.html')
    expect(native.at(-1)).toEqual(['/workspace/site/index.html', 'openHtml'])
    expect(requests).toEqual([url])
    await expect(
      workspaceRuntimeFiles.atlasReadLinkedFile(...scope, '/workspace/expired.txt'),
    ).rejects.toThrow('unauthorized')
    expect(
      await workspaceRuntimeFiles.atlasReadLinkedFile(...scope, '/workspace/missing locally.txt'),
    ).toMatchObject({ name: 'missing locally.txt', origin: 'agent' })
    expect(requests).toHaveLength(2)
    expect(requests[1]).toContain('/agent-runtimes/runtime/files/content')
  } finally {
    fetch.mockRestore()
    if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow)
    else Reflect.deleteProperty(globalThis, 'window')
    if (oldDocument) Object.defineProperty(globalThis, 'document', oldDocument)
    else Reflect.deleteProperty(globalThis, 'document')
  }
})
