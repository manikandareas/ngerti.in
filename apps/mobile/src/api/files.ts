// The files of messages. Their bytes go to and from the store itself, without the session token.
import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto'
import { Directory, File, Paths } from 'expo-file-system'

import { ApiError } from './client'
import { normalizeOrigin, servers } from './servers'

import type { Api } from './client'
import type { Server } from './servers'

export const MAX_FILE_BYTES = 100 * 1000 * 1000

type Outgoing = { uri: string; fileName: string; size: number; mediaType?: string }
type Group = {
  status: 'pending' | 'ready' | 'partial' | 'failed'
  files: { fileName: string; status: string; downloadUrl?: string }[]
}

const refused = (code: string, status = 400) =>
  new ApiError(status, code, 'This file could not be transferred')

function safe(url: string): string {
  if (!normalizeOrigin(url, __DEV__)) throw refused('unsafe_url')

  return url
}

/** Uploads and finalizes; gives the group id a message refers to. */
export async function upload(
  api: Api,
  teamId: string,
  files: Outgoing[],
  signal?: AbortSignal,
): Promise<string> {
  const path = `/teams/${encodeURIComponent(teamId)}/file-transfers`
  const { groupId, files: targets } = await api.send<{
    groupId: string
    files: { uploadUrl: string }[]
  }>('POST', path, {
    direction: 'upload',
    files: files.map(({ uri, fileName, size, mediaType }) => ({
      fileName,
      // The store takes exactly this many bytes, and a picker may name the size of the original.
      size: new File(uri).size || size,
      contentType: mediaType,
    })),
  })

  // One after the other: a phone's upload is slow, and one that fails ends them all.
  for (const [i, { uri, mediaType }] of files.entries()) {
    const { status } = await new File(uri).upload(safe(targets[i].uploadUrl), {
      httpMethod: 'PUT',
      headers: mediaType ? { 'Content-Type': mediaType } : {},
      signal,
    })

    if (status < 200 || status > 299) throw refused('upload_failed', status)
  }
  const { status } = await api.send<Group>('POST', `${path}/${groupId}/finalize`)

  if (status !== 'ready') throw refused('upload_failed')

  return groupId
}

async function groupOf(api: Api, teamId: string, sessionId: string, groupId: string) {
  const group = encodeURIComponent(groupId)

  try {
    return await api.get<Group>(
      `/agent/conversations/${encodeURIComponent(sessionId)}/attachments/${group}`,
      { teamId },
    )
  } catch (error) {
    // Only a channel has its files there.
    if (!(error instanceof ApiError) || error.status !== 404) throw error

    return api.get<Group>(`/teams/${encodeURIComponent(teamId)}/file-transfers/${group}/download`)
  }
}

const downloads = (server: string) => new Directory(Paths.cache, 'downloads', server)

servers.onSessionEnd((id) => {
  const folder = downloads(id)

  if (folder.exists) folder.delete()
})

// Bound the amount of selectable text laid out in a single native view.
export async function previewText(uri: string, name: string) {
  if (!/\.(md|markdown|txt|csv)$/i.test(name)) return
  const file = new File(uri)

  if (!file.size || file.size > 128 * 1024) return

  return file.text().catch(() => undefined)
}

/** Puts one file in the app's cache and gives its local uri, for a preview or the share sheet. */
export async function download(
  api: Api,
  { id, teamId }: Pick<Server, 'id' | 'teamId'>,
  sessionId: string,
  { groupId, url, fileName }: { groupId?: string; url?: string; fileName?: string },
): Promise<string> {
  let removed = false
  const stop = servers.onSessionEnd((server) => {
    if (server === id) removed = true
  })

  try {
    // Two files of one message may share a name; the server gives nothing else to tell them apart.
    const file = groupId
      ? (await groupOf(api, teamId, sessionId, groupId)).files.find(
          (one) => fileName === undefined || one.fileName === fileName,
        )
      : undefined
    const from = groupId ? file?.downloadUrl : url

    if (!from) throw refused('not_found', 404)
    const [, data] = /^data:[^,]*;base64,(.+)$/s.exec(from) ?? []
    const folder = new Directory(
      downloads(id),
      groupId && /^[a-zA-Z0-9_-]+$/.test(groupId)
        ? groupId
        : await digestStringAsync(CryptoDigestAlgorithm.SHA256, groupId ?? from),
    )
    const name =
      file?.fileName ?? fileName ?? (data ? '' : (new URL(from).pathname.split('/').at(-1) ?? ''))
    // The share sheet shows the name, so it stays as it is but for what could leave the folder.
    const kept = name
      .replace(/[\\/:]/g, '_')
      .slice(-120)
      .replace(/^\.+/, '')
    const target = new File(folder, kept || 'file')

    if (removed) throw refused('signed_out', 401)
    folder.create({ intermediates: true, idempotent: true })
    try {
      if (data) await target.write(data, { encoding: 'base64' })
      else await File.downloadFileAsync(safe(from), target, { idempotent: true })
      if (removed) throw refused('signed_out', 401)
    } catch (error) {
      // Android keeps what it had when a download breaks off.
      if (target.exists) target.delete()
      throw error
    }

    return target.uri
  } finally {
    stop()
  }
}
