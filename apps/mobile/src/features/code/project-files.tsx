import { useRouter } from 'expo-router'
import { shareAsync } from 'expo-sharing'
import { ArrowUp, FileText, Folder, GitBranch, SquareTerminal } from 'lucide-react-native'
import { useState } from 'react'
import { FlatList, ScrollView, View } from 'react-native'

import { ApiError } from '../../api/client'
import { download, previewText } from '../../api/files'
import { useSession, useConversations, useTeamQuery } from '../../api/hooks'
import { servers } from '../../api/servers'
import { copy } from '../../copy'
import { NavBar } from '../../kit/bars'
import { BigButton, IconButton } from '../../kit/buttons'
import { Icon } from '../../kit/icon'
import { useInsets } from '../../kit/insets'
import { Ready } from '../../kit/page'
import { Row } from '../../kit/rows'
import { SearchField } from '../../kit/search-field'
import { snack } from '../../kit/snack'
import { T } from '../../kit/text'
import { keyOf, statusOf, teamPath } from '../account/query'
import { isBot } from '../chat/bots'
import { pathOf } from '../chat/read'

import { expectedWorkspace } from './groups'

type FolderData = { entries: { name: string; kind: 'file' | 'directory' }[]; truncated: boolean }
type FileData = { text: string | null; binary: boolean; uri?: string }

export function ProjectFiles({ id }: { id: string }) {
  const router = useRouter()
  const { clear } = useInsets()
  const conversations = useConversations()
  const task = conversations.data?.find((t) => t.sessionId === id)
  const session = useSession()
  const runtime = task && isBot(task) && task.isOwner !== false ? task.runtimeId : undefined
  const base = (team: string) =>
    `${teamPath(team)}/agent-runtimes/${encodeURIComponent(runtime ?? '')}/files`
  const binding = runtime ?? (task && expectedWorkspace(task))
  const expected = JSON.stringify(binding)
  const [path, setPath] = useState('')
  const [file, setFile] = useState('')
  const [q, search] = useState('')
  const folder = useTeamQuery({
    key: keyOf('workspace-files', id, expected, path),
    enabled: !!binding,
    secret: true,
    read: (api, teamId) =>
      runtime
        ? api.get<FolderData>(base(teamId), {
            sessionId: id,
            path: path ? `/workspace/${path}` : '/workspace',
          })
        : api.get<FolderData>(pathOf(id, '/project-workspace/files'), {
            teamId,
            path,
            expectedWorkspace: expected,
          }),
  })
  const preview = useTeamQuery({
    key: keyOf('workspace-file', id, expected, file),
    enabled: !!binding && !!file,
    secret: true,
    read: async (api, teamId): Promise<FileData> => {
      if (runtime && session) {
        const { data, name } = await api.get<{ name: string; data: string }>(
          `${base(teamId)}/content`,
          { sessionId: id, path: `/workspace/${file}` },
        )

        if (servers.active() !== session.server) throw new Error('Workspace changed')
        if (data === '') return { text: '', binary: false }
        const uri = await download(api, session.server, id, {
          fileName: name,
          url: `data:application/octet-stream;base64,${data}`,
        })
        const text = await previewText(uri, name)

        return { uri, text: text ?? null, binary: text === undefined }
      }

      return api.get<FileData>(pathOf(id, '/project-workspace/file'), {
        teamId,
        path: file,
        expectedWorkspace: expected,
      })
    },
  })
  const listing = folder.data
  const read = file ? preview : folder
  const offline = runtime && read.error instanceof ApiError && read.error.code === 'runtime_offline'
  const words = copy()
  const up = () => {
    if (file) setFile('')
    else {
      setPath(path.split('/').slice(0, -1).join('/'))
      search('')
    }
  }

  return (
    <View className="flex-1 bg-surface-canvas">
      <NavBar
        title={runtime ? words.mobile.botFiles : words.mobile.files}
        note={file || path || task?.title}
        onBack={file || path ? up : undefined}
        right={
          !runtime && (
            <>
              <IconButton
                icon={GitBranch}
                label={words.code.changes}
                onPress={() => router.navigate(`/review/${id}`)}
              />
              <IconButton
                icon={SquareTerminal}
                label={words.code.terminal}
                onPress={() => router.navigate(`/terminal/${id}`)}
              />
            </>
          )
        }
      />
      {offline ? (
        <View className="flex-1 justify-center gap-3 px-5">
          <T className="text-center text-secondary">{words.mobile.offlineFiles}</T>
          <BigButton onPress={() => router.push('/account/computers')}>
            {words.account.pages.computers[0]}
          </BigButton>
          <BigButton tone="quiet" onPress={() => void read.refetch()}>
            {words.common.retry}
          </BigButton>
        </View>
      ) : !binding ? (
        <Ready status={statusOf(conversations)} onRetry={() => void conversations.refetch()}>
          <T className="p-5 text-secondary">{words.review.unsupported}</T>
        </Ready>
      ) : file ? (
        <Ready status={statusOf(preview)} onRetry={() => void preview.refetch()}>
          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: clear }}>
            {preview.data?.uri && (
              <BigButton
                onPress={() =>
                  void shareAsync(preview.data.uri!).catch(() =>
                    snack.show({ text: words.common.failed }),
                  )
                }
              >
                {words.mobile.openFile}
              </BigButton>
            )}
            <T selectable className="font-mono text-[13px] leading-5">
              {preview.data?.binary
                ? words.review.binary
                : (preview.data?.text ?? words.review.tooBig)}
            </T>
          </ScrollView>
        </Ready>
      ) : (
        <>
          <SearchField label={words.search.title} value={q} onChange={search} />
          <Ready status={statusOf(folder)} onRetry={() => void folder.refetch()}>
            <FlatList
              data={listing?.entries.filter((e) => e.name.toLowerCase().includes(q.toLowerCase()))}
              keyExtractor={(e) => e.name}
              contentContainerStyle={{ paddingBottom: clear }}
              keyboardShouldPersistTaps="handled"
              ListHeaderComponent={
                path ? <Row title=".." lead={<Icon of={ArrowUp} />} onPress={up} /> : undefined
              }
              ListEmptyComponent={
                <T className="p-5 text-secondary">{q ? words.search.none : words.mobile.noFiles}</T>
              }
              ListFooterComponent={
                listing?.truncated ? (
                  <T className="p-5 text-secondary">{words.mobile.truncated}</T>
                ) : undefined
              }
              renderItem={({ item }) => (
                <Row
                  title={item.name}
                  lead={<Icon of={item.kind === 'file' ? FileText : Folder} />}
                  onPress={() => {
                    const next = [path, item.name].filter(Boolean).join('/')

                    if (item.kind === 'file') setFile(next)
                    else {
                      setPath(next)
                      search('')
                    }
                  }}
                />
              )}
            />
          </Ready>
        </>
      )}
    </View>
  )
}
