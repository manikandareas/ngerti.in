import { request, workspaceDocumentSignal } from './workspace-request.ts'
import type { FileTransferGroup } from './types/app-misc'

const loopbackHosts = ['127.0.0.1', 'localhost']

export const transferPath = (teamId: string) =>
  `/teams/${encodeURIComponent(teamId)}/file-transfers`

export const localWorkspaceFileGroup = 'desktop-local'
export const localWorkspaceFileUrl = (fileId: string, download = false) =>
  `/_workspace/desktop-file-bytes/${encodeURIComponent(fileId)}${download ? '?download=1' : ''}`

export function storageUrl(value: string) {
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
  const session = sessionId ? `/agent-sessions/${encodeURIComponent(sessionId)}` : ''

  return channelId
    ? `/agent/conversations/${encodeURIComponent(channelId)}/attachments/${id}?teamId=${encodeURIComponent(teamId)}`
    : `${session}${transferPath(teamId)}/${id}/download`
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

export async function resolveFiles(args: FileGroupScope) {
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

export function fetchFile(args: FileGroupScope & { fileId: string }) {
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

export function download(url: string, fileName: string) {
  const link = document.createElement('a')

  link.href = url
  link.download = fileName
  link.referrerPolicy = 'no-referrer'
  link.click()
}
