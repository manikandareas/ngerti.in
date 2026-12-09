import { useQuery } from '@tanstack/react-query'
import { useReducer } from 'react'

import { api } from '../../../api'

import { useAccountLabelledInstances } from '../../../hooks/useAccountLabelledInstances'
import { useLocalRuntimeState } from '../../../hooks/useLocalRuntimeState'
import { useRuntimeInstances } from '../../../hooks/useRuntimeInstances'
import { useRuntimeQuotas } from '../../../hooks/useRuntimeQuotas'
import { useThisComputer } from '../../../hooks/useThisComputer'
import { newChatAgent, usable } from '../../../lib/agentName'
import { projectMatchesRuntime, useNextRegisteredProject } from '../../../lib/taskProjects'
import { pendingLocalAgents } from '../../../lib/localAgentReady'
import { withApiKeyAgents } from '../../../lib/providerPresentation'

import {
  chooseAgent,
  newChatChoiceKey,
  readNewChatChoice,
  saveNewChatChoice,
} from './newChatChoice'

import type { NewChatChoice } from './newChatChoice'
import type { SessionConfigPick } from '../../../api/session-config-types'

const NO_PICK: SessionConfigPick = {}

export function useNewConversationRuntime(teamId?: string) {
  // One saved choice for every new chat, pane and restart of this team.
  const [, rerender] = useReducer((count: number) => count + 1, 0)
  const catalog = useRuntimeInstances(teamId)
  const runtimeQuotas = useRuntimeQuotas(teamId)
  const owner = useThisComputer()
  const localState = useLocalRuntimeState()
  // A computer that holds several accounts for one provider tells its agents apart by account.
  const listed = useAccountLabelledInstances(catalog.instances)
  const instances = teamId
    ? [...listed, ...pendingLocalAgents(localState, catalog.instances)]
    : listed
  // Shares Settings' cache key, so a key added or revoked there shows here at once.
  const { data: connections = [] } = useQuery({
    queryKey: ['provider-connections', teamId] as const,
    queryFn: () => api.atlasListProviderConnections(teamId!),
    enabled: Boolean(teamId) && typeof window.api?.atlasListProviderConnections === 'function',
  })
  // What the new-chat picker lists: an API key is an entry of its own (see withApiKeyAgents).
  const options = withApiKeyAgents(instances, connections)
  const project = useNextRegisteredProject(teamId)
  const choiceKey = newChatChoiceKey(teamId) + (project ? `:project:${project.id}` : '')
  const defaultChoice: NewChatChoice | undefined = project?.settings.defaultRuntimeId
    ? {
        runtimeId: project.settings.defaultRuntimeId,
        ...(project.settings.defaultModel
          ? { pick: { model: project.settings.defaultModel } }
          : {}),
      }
    : undefined
  const savedChoice = readNewChatChoice(choiceKey)
  const eligible = project
    ? options.filter(
        (instance) => instance.kind === 'local' && projectMatchesRuntime(project, instance),
      )
    : options
  const choice =
    defaultChoice && !eligible.some((agent) => agent.id === savedChoice?.runtimeId && usable(agent))
      ? defaultChoice
      : (savedChoice ?? defaultChoice)
  // The saved agent stands while it is usable; otherwise the nearest one, never none.
  // So an agent connected from the home composer is picked the moment it lists.
  const selected = newChatAgent(eligible, choice?.runtimeId, owner, (instance) => {
    const windows = runtimeQuotas.get(instance.id)?.windows ?? []

    return windows.length ? Math.max(...windows.map((window) => window.usedPercent)) : undefined
  })
  const chosen = selected?.id === choice?.runtimeId ? selected : undefined
  // The agent that runs the chat: an API key's entry stands for its computer's Pi.
  const runtime = selected?.apiKeyOf
    ? instances.find((instance) => instance.id === selected.apiKeyOf?.runtimeId)
    : selected

  function save(next: NewChatChoice) {
    saveNewChatChoice(choiceKey, next)
    rerender()
  }

  function selectConversationRuntime(runtimeId: string) {
    save(chooseAgent(choice, runtimeId))
  }

  const selectedRuntimeId = selected?.id

  function pickNewConversationSessionConfig(pick: SessionConfigPick) {
    if (selectedRuntimeId) save({ runtimeId: selectedRuntimeId, pick })
  }

  return {
    newConversationRuntime: runtime ?? null,
    /** The picker's entry for it: the API key's own when one is chosen. */
    newConversationAgent: selected ?? null,
    newConversationOptions: options,
    newConversationSessionConfig: (chosen === selected && choice?.pick) || NO_PICK,
    pickNewConversationSessionConfig,
    newConversationProviderConnectionId: selected?.apiKeyOf?.connectionId,
    runtimeInstances: instances,
    runtimeInstancesLoading: catalog.loading && instances.length === 0,
    runtimeInstancesError: catalog.error,
    selectConversationRuntime,
    runtimeQuotas,
  }
}
