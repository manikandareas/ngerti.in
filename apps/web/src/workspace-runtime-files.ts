import {
  localWorkspaceFileGroup,
  localWorkspaceFileUrl,
  workspaceFileUrl,
} from './workspace-attachments.ts'
import { workspaceDesktopBridge } from './workspace-oauth.ts'
import { request, withQuery, workspaceError } from './workspace-request.ts'

const filesPath = (teamId: string, runtimeId: string) =>
  `/teams/${encodeURIComponent(teamId)}/agent-runtimes/${encodeURIComponent(runtimeId)}/files`

async function localFile<T>(
  path: string,
  action: 'read' | 'prepare' | 'openHtml',
): Promise<T | null> {
  const response = await workspaceDesktopBridge()?.linkedWorkspaceFile?.(path, action)

  if (!response || response.status === 404) return null
  if (!response.ok) throw await workspaceError(response)

  return response.json() as Promise<T>
}

const readFile: Window['api']['atlasReadRuntimeFile'] = (teamId, runtimeId, sessionId, path) =>
  request(
    withQuery(`${filesPath(teamId, runtimeId)}/content`, { sessionId, path }),
    'GET',
    undefined,
    20_000,
  )

const transferFile: Window['api']['atlasTransferRuntimeFile'] = async (
  teamId,
  runtimeId,
  sessionId,
  path,
) => {
  const { groupId, fileId, fileName, size } = await request<{
    groupId: string
    fileId: string
    fileName: string
    size: number
  }>(`${filesPath(teamId, runtimeId)}/transfer`, 'POST', { sessionId, path }, 130_000)

  return {
    groupId,
    fileId,
    fileName,
    size,
    url: workspaceFileUrl({ teamId, groupId, fileId }, 'preview'),
  }
}

export const workspaceRuntimeFiles = {
  atlasListRuntimeFiles: (teamId, runtimeId, sessionId, path) =>
    request(withQuery(filesPath(teamId, runtimeId), { sessionId, path }), 'GET', undefined, 20_000),
  atlasReadRuntimeFile: readFile,
  atlasReadLinkedFile: async (...args) => {
    const file = await localFile<Awaited<ReturnType<typeof readFile>>>(args[3], 'read')

    return file
      ? { ...file, origin: 'this-computer' }
      : { ...(await readFile(...args)), origin: 'agent' }
  },
  atlasTransferRuntimeFile: transferFile,
  atlasTransferLinkedFile: async (...args) => {
    const file = await localFile<{ fileId: string; fileName: string; size: number }>(
      args[3],
      'prepare',
    )

    return file
      ? {
          ...file,
          groupId: localWorkspaceFileGroup,
          url: localWorkspaceFileUrl(file.fileId),
          origin: 'this-computer',
        }
      : { ...(await transferFile(...args)), origin: 'agent' }
  },
  atlasOpenHtmlFile: async (local, teamId, runtimeId, sessionId, path) => {
    if (!/\.html?$/i.test(path)) throw new Error('Only HTML files can open in the browser.')
    if (local) {
      const opened = await localFile<{ opened: boolean }>(path, 'openHtml')

      if (!opened?.opened) throw new Error('The file is no longer on this computer.')

      return
    }
    const desktop = workspaceDesktopBridge()

    if (desktop?.openWorkspaceHtml) {
      const { groupId, fileId } = await transferFile(teamId, runtimeId, sessionId, path)

      await desktop.openWorkspaceHtml({ teamId, groupId, fileId })

      return
    }
    const preview = window.open('about:blank', '_blank')

    if (!preview) throw new Error('Allow pop-ups from this workspace to open the file.')
    preview.opener = null
    try {
      const { groupId, fileId } = await transferFile(teamId, runtimeId, sessionId, path)

      if (!preview.closed)
        preview.location.replace(workspaceFileUrl({ teamId, groupId, fileId }, 'html'))
    } catch (error) {
      preview.close()
      throw error
    }
  },
} satisfies Partial<Window['api']>
