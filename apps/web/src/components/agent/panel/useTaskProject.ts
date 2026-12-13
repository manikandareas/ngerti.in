import { useCodeHost } from '../../../app/workspace/code/CodeContext'
import { useEffect } from 'react'
import { useThisComputer } from '../../../hooks/useThisComputer.ts'
import { agentTier } from '../../../lib/agentName'
import { useNextRegisteredProject, useNextTaskProject } from '../../../lib/taskProjects'
import type { PanelViewCtx } from './ctx'
import type { RuntimeInstance } from '../../../types/runtime'

/** A task started from a project runs on this computer, where its folder is. */
export function useTaskProject(
  c: PanelViewCtx,
  computer: ReturnType<typeof useThisComputer>,
): string | null {
  const { teamId, newConversationRuntime, runtimeInstances, selectConversationRuntime } = c
  const host = useCodeHost()
  const folder = useNextTaskProject(teamId)
  const project = host ? (host.project?.rootPath ?? null) : folder
  const legacy = useNextRegisteredProject(teamId)
  const registered = host ? host.project : legacy

  useEffect(() => {
    // Registered projects have an independent choice in useNewConversationRuntime.
    if (registered) return
    const here = (agent: RuntimeInstance) =>
      agent.kind === 'local' && agentTier(agent, computer) === 'local'

    if (!project || (newConversationRuntime && here(newConversationRuntime))) return
    const agent = runtimeInstances.find(
      (instance) => instance.status === 'active' && here(instance),
    )

    if (agent) selectConversationRuntime(agent.id)
  }, [
    project,
    registered,
    newConversationRuntime,
    runtimeInstances,
    computer,
    selectConversationRuntime,
  ])

  return project
}
