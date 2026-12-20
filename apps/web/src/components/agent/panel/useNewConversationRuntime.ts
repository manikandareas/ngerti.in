import { useCodeHost } from '../../../app/workspace/code/CodeContext'
import { useCallback, useLayoutEffect, useMemo, useReducer } from 'react'

import { useAccountLabelledInstances } from '../../../hooks/useAccountLabelledInstances'
import { useLocalRuntimeState } from '../../../hooks/useLocalRuntimeState'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { useRuntimeInstances } from '../../../hooks/useRuntimeInstances'
import { useRuntimeQuotas } from '../../../hooks/useRuntimeQuotas'
import { useThisComputer } from '../../../hooks/useThisComputer'
import { newChatAgent, usable } from '../../../lib/agentName'
import { projectMatchesRuntime, useNextRegisteredProject } from '../../../lib/taskProjects'
import { pendingLocalAgents } from '../../../lib/localAgentReady'
import { chatAccounts } from '../../../lib/providerPresentation'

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
  // Flow shares a choice across the team’s panes. Code owns each choice with its draft.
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
  const userId = useCurrentUser()?.id
  const options = chatAccounts(instances, 'workspace')
  const host = useCodeHost()
  const legacy = useNextRegisteredProject(teamId)
  const project = host ? host.project : legacy
  const baseKey = newChatChoiceKey(teamId, userId) + (project ? `:project:${project.id}` : '')
  const assignment = host?.draft?.bot
  const bot = host?.bot
  const choiceKey = host?.draft
    ? JSON.stringify([host.draft.projectId, assignment?.id, assignment?.revision])
    : baseKey
  const defaultChoice: NewChatChoice | undefined = project?.settings.defaultRuntimeId
    ? {
        runtimeId: project.settings.defaultRuntimeId,
        ...(project.settings.defaultModel
          ? { pick: { model: project.settings.defaultModel } }
          : {}),
      }
    : undefined
  const savedChoice = host?.draft ? host.draft.choices?.[choiceKey] : readNewChatChoice(choiceKey)
  const eligible = project
    ? options.filter(
        (instance) => instance.kind === 'local' && projectMatchesRuntime(project, instance),
      )
    : options
  const last =
    host?.draft && project && !assignment && !defaultChoice && !savedChoice
      ? readNewChatChoice(newChatChoiceKey(teamId, userId))
      : undefined
  const inherited =
    last &&
    eligible.some(
      (agent) => !agent.apiKeyOf && agent.id === last.runtimeId && usable(agent) && !agent.starting,
    )
      ? last
      : undefined
  // A Bot has a fixed connection. Never substitute the account default
  // while the Bot list, its runtime, or the original API key is unavailable.
  const botAgent =
    bot &&
    eligible.find(
      (agent) =>
        agent.provider === bot.agentRuntime &&
        (bot.providerConnectionId
          ? agent.apiKeyOf?.connectionId === bot.providerConnectionId &&
            agent.apiKeyOf.runtimeId === bot.runtimeId
          : !agent.apiKeyOf && agent.id === bot.runtimeId),
    )
  const botPick = useMemo(
    () => ({
      ...(project?.settings.defaultRuntimeId === bot?.runtimeId && project?.settings.defaultModel
        ? { model: project.settings.defaultModel }
        : {}),
      ...bot?.pick,
    }),
    [bot, project],
  )
  const choice = assignment
    ? botAgent && {
        runtimeId: botAgent.id,
        pick: savedChoice?.runtimeId === botAgent.id ? savedChoice.pick : botPick,
      }
    : (savedChoice ?? defaultChoice ?? inherited)
  // Never replace an explicit choice with another payer when a refresh loses it.
  const available = eligible.filter((agent) => usable(agent) && !agent.starting)
  const selected = assignment
    ? botAgent
    : choice
      ? eligible.find((agent) => agent.id === choice.runtimeId)
      : host
        ? newChatAgent(
            eligible.filter((agent) => !agent.apiKeyOf),
            undefined,
            owner,
          )
        : available.length === 1 && !catalog.error
          ? available[0]
          : undefined
  const chosen = selected?.id === choice?.runtimeId ? selected : undefined
  // A named key selects its computer's runtime and keeps a separate billing identity.
  const runtime = selected?.apiKeyOf
    ? instances.find((instance) => instance.id === selected.apiKeyOf?.runtimeId)
    : selected

  const save = useCallback(
    (next: NewChatChoice) => {
      if (host?.draft) {
        if (host.draft.launching) return
        host.chooseDraft({
          ...host.draft,
          choices: { ...host.draft.choices, [choiceKey]: next },
        })

        return
      }
      saveNewChatChoice(choiceKey, next)
      rerender()
    },
    [host, choiceKey],
  )

  // Pin the first visible selection until the draft is sent or explicitly discarded.
  useLayoutEffect(() => {
    const draft = host?.draft

    if (!host && userId && !savedChoice && selected && !catalog.error) {
      save(choice ?? { runtimeId: selected.id })
      return
    }
    if (!draft || draft.bot || !project || draft.inheritCheckout || savedChoice || draft.launching)
      return
    if (choice) save(choice)
    else if (selected && usable(selected) && !selected.starting) save({ runtimeId: selected.id })
  }, [choice, host, userId, catalog.error, project, savedChoice, selected, save])

  function selectConversationRuntime(runtimeId: string) {
    if (assignment) return
    save(chooseAgent(choice, runtimeId))
  }

  const selectedRuntimeId = selected?.id

  function pickNewConversationSessionConfig(pick: SessionConfigPick) {
    if (selectedRuntimeId) save({ runtimeId: selectedRuntimeId, pick })
  }

  return {
    newConversationRuntime: catalog.error ? null : (runtime ?? null),
    /** The picker's entry for it: the API key's own when one is chosen. */
    newConversationAgent: catalog.error ? null : (selected ?? null),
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
