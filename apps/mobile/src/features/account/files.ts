// File: what Bots have handed to this person.
import { useMemo } from 'react'

import { download } from '../../api/files'
import { useSession, useTeamQuery } from '../../api/hooks'

import { keyOf, statusOf, teamPath } from './query'

export type FileRow = {
  id: string
  groupId: string
  name: string
  size: number | null
  type: string | null
  createdAt: string
  expiresAt: string
}

type Group = {
  groupId: string
  createdAt: string
  expiresAt: string
  files: {
    id: string
    fileName: string
    size: number | null
    contentType: string | null
    status: string
  }[]
}

export const fileRows = (groups: readonly Group[]): FileRow[] =>
  groups.flatMap(({ groupId, createdAt, expiresAt, files }) =>
    files
      .filter((file) => file.status === 'ready')
      .map(({ id, fileName, size, contentType }) => ({
        id,
        groupId,
        name: fileName,
        size,
        type: contentType,
        createdAt,
        expiresAt,
      })),
  )

export function useFiles() {
  const query = useTeamQuery({
    key: keyOf('files'),
    read: async (api, teamId) =>
      (await api.get<{ groups: Group[] }>(`${teamPath(teamId)}/file-transfers/downloads`)).groups,
  })
  const session = useSession()
  const rows = useMemo(() => fileRows(query.data ?? []), [query.data])

  return {
    status: statusOf(query),
    rows,
    refetch: (): Promise<unknown> => query.refetch(),
    /** The local uri of the file, for the share sheet. */
    async open({ id, groupId, name }: FileRow): Promise<string> {
      if (!session) throw new Error('There is no session to read with.')
      const { api, server } = session
      const { files } = await api.get<{ files: { id: string; downloadUrl?: string }[] }>(
        `${teamPath(server.teamId)}/file-transfers/${encodeURIComponent(groupId)}/download`,
      )
      const url = files.find((file) => file.id === id)?.downloadUrl

      // Without a group id `download` takes the address as it is; no conversation is needed.
      return download(api, server.teamId, '', { url, fileName: name })
    },
  }
}
