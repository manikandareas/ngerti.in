import { Plus, X } from 'lucide-react'
import { useCallback, useEffect, useRef } from 'react'

import { accountScoped } from '../../app/accountStorage'
import { useThisComputer } from '../../hooks/useThisComputer'
import { t } from '../../i18n'
import { registerProject, useProjectRegistry } from '../../lib/projectRegistry'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import {
  projectName,
  removeProject,
  startNextTaskIn,
  useAddedProjects,
} from '../../lib/taskProjects'

import { NewChatButton } from './NewChatButton'
import { AddProjectButton, ProjectSettingsButton, RowButton } from './project-actions'
import { setSidebarMode } from './sidebarModeStore'
import { withProjects } from './task-projects'

import type { Item, Section } from './types'
import type { ReactNode } from 'react'

/** The "+" beside Chats, which opens what it created, and Add project beside Tasks. */
export function chatSectionActions(
  teamId: string,
  onSelect: (key: string) => void,
  onNewTask?: () => void,
): Record<string, ReactNode> {
  return {
    Channels: (
      <NewChatButton
        onNewTask={onNewTask}
        teamId={teamId}
        onCreated={(sessionId) => {
          void queryClient.invalidateQueries({ queryKey: queryKeys.proactive(teamId) })
          void queryClient.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
          onSelect(`agent-session:${sessionId}`)
        }}
      />
    ),
    Tasks: <AddProjectButton teamId={teamId} />,
  }
}

/**
 * Groups Tasks under their projects; a project's "+" starts a new task in it,
 * and a plain New task starts in none.
 */
export function useProjectRows(
  teamId: string,
  onSelect: (key: string) => void,
  toggleGroup: (section: Pick<Section, 'title'>) => void,
) {
  const added = useAddedProjects(teamId)
  const { data: registered } = useProjectRegistry(teamId)
  const computer = useThisComputer()
  const attempted = useRef(new Set<string>())

  useEffect(() => {
    if (!computer || !teamId) return
    const scope = accountScoped(teamId)

    for (const path of added) {
      const key = JSON.stringify([scope, computer.userId, computer.deviceId, path])

      if (attempted.current.has(key)) continue
      attempted.current.add(key)
      void registerProject(teamId, computer.deviceId, path)
        .then(() => {
          if (accountScoped(teamId) !== scope) return
          removeProject(teamId, path)
          void queryClient.invalidateQueries({ queryKey: queryKeys.projects(teamId) })
          void queryClient.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
        })
        .catch(() => {
          /* Legacy folder remains available for retry after reconnect. */
        })
    }
  }, [added, computer, teamId])

  const rows = useCallback(
    (tasks: Item[]) =>
      withProjects(
        tasks,
        added,
        (key, path, empty, project) => ({
          onActivate: () => toggleGroup({ title: key }),
          ...(project?.icon
            ? {
                iconNode: (
                  <span className="text-sm" aria-hidden>
                    {project.icon}
                  </span>
                ),
              }
            : {}),
          ...(path &&
            (project || added.includes(path)) && {
              actions: (
                <>
                  {!project?.archivedAt && (
                    <RowButton
                      label={t('New task in {name}', { name: project?.name ?? projectName(path) })}
                      onPress={() => {
                        setSidebarMode(teamId, 1)
                        startNextTaskIn(teamId, path, project)
                        onSelect('team.agent')
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" strokeWidth={1.8} />
                    </RowButton>
                  )}
                  {project && <ProjectSettingsButton teamId={teamId} project={project} />}
                  {empty && !project && (
                    <RowButton
                      label={t('Remove project')}
                      onPress={() => removeProject(teamId, path)}
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={1.8} />
                    </RowButton>
                  )}
                </>
              ),
            }),
        }),
        registered,
      ),
    [added, registered, teamId, onSelect, toggleGroup],
  )
  const select = useCallback(
    (key: string) => {
      if (key === 'team.agent') startNextTaskIn(teamId, null)
      onSelect(key)
    },
    [teamId, onSelect],
  )

  return { rows, select }
}
