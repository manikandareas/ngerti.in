import { useQuery } from '@tanstack/react-query'
import { FolderOpen, Loader2 } from 'lucide-react'
import { api } from '../api'
import { WorkspaceFiles } from '../components/agent/summary/WorkspaceFiles'
import { workspaceBindingKey } from '../api/workspace-binding'
import { PageMeta } from '../app/pageMeta'
import { FilesPane } from '../components/secondary-sidebar/FilesPane'
import { Empty } from '../components/secondary-sidebar/rows'
import { Button } from '../components/ui/button'
import { useWorkspaceTab } from '../hooks/useWorkspaceTab'
import { t } from '../i18n'

export function RuntimeFilesView({
  teamId,
  filePath,
  onOpenConversation,
  onReference,
}: {
  teamId: string
  filePath?: string
  onOpenConversation: (sessionId: string) => void
  onReference?: (path: string) => void
}) {
  const { conversationId, fileSource, refreshKey, isActive } = useWorkspaceTab()
  const sessionId = fileSource?.sessionId ?? conversationId
  const defaultRoot = !fileSource?.messageId && (!filePath || filePath === '/workspace/')
  const project = useQuery({
    queryKey: ['sidebar-files-binding', teamId, sessionId],
    queryFn: () =>
      api.agentGetConversation(sessionId!, teamId, { messages: 'omit', runtimeState: 'omit' }),
    enabled: Boolean(defaultRoot && sessionId && isActive),
    retry: false,
  })
  const workspace = project.data?.workspace
  const binding =
    defaultRoot &&
    project.data?.isOwner === true &&
    workspace?.computer &&
    (!workspace.state || workspace.state === 'ready')
      ? { path: workspace.path, workspaceId: workspace.workspaceId, computer: workspace.computer }
      : undefined

  return (
    <PageMeta pageKey="team.files" title={t('Files')} icon={<FolderOpen className="size-3.5" />}>
      {defaultRoot && sessionId && (project.isPending || project.isError) ? (
        project.isError ? (
          <Empty icon={<FolderOpen />} title={t('Could not load workspace files')}>
            <Button size="sm" variant="secondary" onClick={() => void project.refetch()}>
              {t('Retry')}
            </Button>
          </Empty>
        ) : (
          <Empty icon={<Loader2 className="animate-spin" />} title={t('Opening workspace…')} />
        )
      ) : binding && sessionId ? (
        <WorkspaceFiles
          key={workspaceBindingKey(binding)}
          teamId={teamId}
          sessionId={sessionId}
          binding={binding}
          onReference={onReference}
          fullPane
        />
      ) : (
        <FilesPane
          key={JSON.stringify([teamId, sessionId, filePath, fileSource?.messageId])}
          teamId={teamId}
          sessionId={sessionId}
          filePath={filePath || undefined}
          messageId={fileSource?.messageId}
          isActive={isActive}
          refreshKey={refreshKey}
          initialConversation={project.data}
          onOpenConversation={onOpenConversation}
        />
      )}
    </PageMeta>
  )
}
