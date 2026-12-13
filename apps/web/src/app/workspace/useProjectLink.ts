import { useRef, useEffect } from 'react'
import { t } from '../../i18n'
import { toast } from '../../components/ui/toast'
import { getProject } from '../../lib/projectRegistry'
import { parseAtlasLink } from '../../lib/atlasLinkMention'
import { draftSurface, newCodeDraft, setWorkMode, workMode } from './code/workMode'
import { selectActiveTab, selectScope } from './store/workspaceState'
import { usePaneId } from './WorkspacePaneContext'
import type { WorkspaceActiveTabResult } from './useWorkspaceActiveTab'
import type { WorkspaceShellStateResult } from './useWorkspaceShellState'
import type { WorkspaceTabSyncResult } from './useWorkspaceTabSync'
import type { WorkspaceTeamsResult } from './useWorkspaceTeams'
import { useStableCallback } from '../../hooks/useStableCallback'

type ProjectLinkContext = Pick<
  WorkspaceShellStateResult &
    WorkspaceTeamsResult &
    WorkspaceActiveTabResult &
    WorkspaceTabSyncResult,
  'workspaceStore' | 'workspaceActions' | 'setSettingsOpen' | 'teams'
>
export function useProjectLink({
  workspaceStore,
  workspaceActions,
  setSettingsOpen,
  teams,
}: ProjectLinkContext) {
  const currentPane = usePaneId()
  const request = useRef(0)

  useEffect(
    () => () => {
      request.current++
    },
    [currentPane, workspaceStore],
  )

  return useStableCallback((url: URL) => {
    const call = ++request.current
    const projectLink = parseAtlasLink(url.href)

    if (projectLink?.type === 'registered-project') {
      const { teamId, projectId } = projectLink
      const before = workspaceStore.getState()

      if (teamId !== selectScope(before)?.teamId || !teams.some((team) => team.id === teamId)) {
        toast.error(t('Private or unavailable'))

        return true
      }
      const mode = workMode(teamId, currentPane)
      const current = () => {
        const after = workspaceStore.getState()

        return (
          call === request.current &&
          selectScope(after)?.teamId === teamId &&
          after.sessionId === before.sessionId &&
          after.mainPageOpen === before.mainPageOpen &&
          selectActiveTab(before)?.id === selectActiveTab(after)?.id &&
          workMode(teamId, currentPane) === mode
        )
      }

      void getProject(teamId, projectId)
        .then((project) => {
          if (!current()) return
          if (project.archivedAt || project.unregisteredAt) {
            toast.error(t('Project unavailable. Choose another project or restore access.'))

            return
          }
          setSettingsOpen(false)
          newCodeDraft(teamId, currentPane, projectId)
          setWorkMode(teamId, currentPane, { filter: projectId })
          workspaceActions.selectSession(null, {
            teamId,
            draftSurface: draftSurface(teamId, currentPane),
          })
        })
        .catch(() => {
          if (current()) toast.error(t('Private or unavailable'))
        })

      return true
    }

    return false
  })
}
