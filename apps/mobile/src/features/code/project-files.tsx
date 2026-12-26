import { useRouter } from 'expo-router'
import { ArrowUp, FileText, Folder, GitBranch, SquareTerminal } from 'lucide-react-native'
import { useState } from 'react'
import { FlatList, ScrollView, View } from 'react-native'

import { useConversations, useTeamQuery } from '../../api/hooks'
import { copy } from '../../copy'
import { NavBar } from '../../kit/bars'
import { IconButton } from '../../kit/buttons'
import { Icon } from '../../kit/icon'
import { useInsets } from '../../kit/insets'
import { Ready } from '../../kit/page'
import { Row } from '../../kit/rows'
import { SearchField } from '../../kit/search-field'
import { T } from '../../kit/text'
import { keyOf, statusOf } from '../account/query'
import { pathOf } from '../chat/read'

import { expectedWorkspace } from './groups'

type FolderData = { entries: { name: string; kind: 'file' | 'directory' }[]; truncated: boolean }
type FileData = { text: string | null; binary: boolean }

export function ProjectFiles({ id }: { id: string }) {
  const router = useRouter()
  const { clear } = useInsets()
  const conversations = useConversations()
  const task = conversations.data?.find((t) => t.sessionId === id)
  const binding = task && expectedWorkspace(task)
  const expected = JSON.stringify(binding)
  const [path, setPath] = useState('')
  const [file, setFile] = useState('')
  const [q, search] = useState('')
  const folder = useTeamQuery({
    key: keyOf('workspace-files', id, expected, path),
    enabled: !!binding,
    secret: true,
    read: (api, teamId) =>
      api.get<FolderData>(pathOf(id, '/project-workspace/files'), {
        teamId,
        path,
        expectedWorkspace: expected,
      }),
  })
  const preview = useTeamQuery({
    key: keyOf('workspace-file', id, expected, file),
    enabled: !!binding && !!file,
    secret: true,
    read: (api, teamId) =>
      api.get<FileData>(pathOf(id, '/project-workspace/file'), {
        teamId,
        path: file,
        expectedWorkspace: expected,
      }),
  })
  const listing = folder.data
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
        title={words.mobile.files}
        note={file || path || task?.title}
        onBack={file || path ? up : undefined}
        right={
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
        }
      />
      {!binding ? (
        <Ready status={statusOf(conversations)} onRetry={() => void conversations.refetch()}>
          <T className="p-5 text-secondary">{words.review.unsupported}</T>
        </Ready>
      ) : file ? (
        <Ready status={statusOf(preview)} onRetry={() => void preview.refetch()}>
          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: clear }}>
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
