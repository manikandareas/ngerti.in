import { useCallback, useLayoutEffect, useMemo, useReducer } from 'react'

import { useCloud } from '../../../api/cloud'
import { useCodeHost } from '../../../app/workspace/code/CodeContext'
import { useAccountLabelledInstances } from '../../../hooks/useAccountLabelledInstances'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { useLocalRuntimeState } from '../../../hooks/useLocalRuntimeState'
import { useRuntimeInstances } from '../../../hooks/useRuntimeInstances'
import { useRuntimeQuotas } from '../../../hooks/useRuntimeQuotas'
import { useThisComputer } from '../../../hooks/useThisComputer'
import { newChatAgent, usable } from '../../../lib/agentName'
import { pendingLocalAgents } from '../../../lib/localAgentReady'
import { chatAccounts } from '../../../lib/providerPresentation'
import { projectMatchesRuntime, useNextRegisteredProject } from '../../../lib/taskProjects'

import {
  chooseAgent,
  newChatChoiceKey,
  readNewChatChoice,
  saveNewChatChoice,
} from './newChatChoice'
import { chosenAccount, planAccount, withPlanAccount } from './planAccount.ts'

import type { NewChatChoice } from './newChatChoice'
import type { SessionConfigPick } from '../../../api/session-config-types'
import type { CodeHost } from '../../../app/workspace/code/CodeContext'
import type { ThisComputer } from '../../../lib/agentName'
import type { Project } from '../../../lib/projectRegistry'
import type { RuntimeInstance } from '../../../types/runtime'

const NO_PICK: SessionConfigPick = {}

const ready = (agent: RuntimeInstance) => usable(agent) && !agent.starting

function projectChoice(project: Project | undefined): NewChatChoice | undefined {
  if (!project?.settings.defaultRuntimeId) return
  const { defaultRuntimeId, defaultModel } = project.settings

  return {
    runtimeId: defaultRuntimeId,
    ...(defaultModel ? { pick: { model: defaultModel } } : {}),
  }
}

/** The choice of the team's other new chats, while its runtime can take a message. */
function inheritedChoice(key: string, eligible: RuntimeInstance[]) {
  const last = readNewChatChoice(key)

  return last &&
    eligible.some((agent) => !agent.apiKeyOf && agent.id === last.runtimeId && ready(agent))
    ? last
    : undefined
}

/** A Bot has a fixed connection. Never substitute the account default
 *  while the Bot list, its runtime, or the original API key is unavailable. */
function agentOfBot(bot: CodeHost['bot'], eligible: RuntimeInstance[]) {
  if (!bot) return
  const { providerConnectionId, runtimeId } = bot
  const bound = ({ id, apiKeyOf }: RuntimeInstance) =>
    providerConnectionId
      ? apiKeyOf?.connectionId === providerConnectionId && apiKeyOf.runtimeId === runtimeId
      : !apiKeyOf && id === runtimeId

  return eligible.find((agent) => agent.provider === bot.agentRuntime && bound(agent))
}

/** Never replaces an explicit choice with another payer when a refresh loses it. */
function selectAgent(
  eligible: RuntimeInstance[],
  choice: NewChatChoice | undefined,
  inCode: boolean,
  owner: ThisComputer,
  error: string | null,
) {
  if (choice) return chosenAccount(eligible, choice.runtimeId)
  if (inCode)
    return newChatAgent(
      eligible.filter((agent) => !agent.apiKeyOf),
      undefined,
      owner,
    )
  const available = eligible.filter(ready)

  return available.length === 1 && !available[0]?.apiKeyOf?.managed && !error
    ? available[0]
    : undefined
}

/** A pick belongs to its choice's runtime, and stays with it while that runtime is unlisted. */
function sessionConfig(selected: RuntimeInstance | undefined, choice: NewChatChoice | undefined) {
  if (selected && selected.id !== choice?.runtimeId) return NO_PICK

  return choice?.pick ?? NO_PICK
}

/** Where the new chat's choice is kept: with its draft in Code, else shared by the team's panes. */
function useChoiceStore(teamId: string | undefined, userId: string | undefined) {
  const [, rerender] = useReducer((count: number) => count + 1, 0)
  const host = useCodeHost()
  const legacy = useNextRegisteredProject(teamId)
  const project = host ? host.project : legacy
  const draft = host?.draft
  const assignment = draft?.bot
  const projectSuffix = project ? `:project:${project.id}` : ''
  const choiceKey = draft
    ? JSON.stringify([draft.projectId, assignment?.id, assignment?.revision])
    : newChatChoiceKey(teamId, userId) + projectSuffix
  const savedChoice = draft ? draft.choices?.[choiceKey] : readNewChatChoice(choiceKey)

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

  return { host, project, assignment, savedChoice, save }
}

/** The new chat's runtime, among `options`: its Bot's, the one chosen, or a default. */
function useSelection(
  { host, project, assignment, savedChoice }: ReturnType<typeof useChoiceStore>,
  options: RuntimeInstance[],
  sharedKey: string,
  error: string | null,
) {
  const owner = useThisComputer()
  const bot = host?.bot
  const eligible = project
    ? options.filter(
        (instance) => instance.kind === 'local' && projectMatchesRuntime(project, instance),
      )
    : options
  const defaultChoice = useMemo(() => projectChoice(project), [project])
  const inherited =
    host?.draft && project && !assignment && !defaultChoice && !savedChoice
      ? inheritedChoice(sharedKey, eligible)
      : undefined
  const botAgent = agentOfBot(bot, eligible)
  const botPick = useMemo(
    () => ({
      ...(project?.settings.defaultRuntimeId === bot?.runtimeId && project?.settings.defaultModel
        ? { model: project.settings.defaultModel }
        : {}),
      ...bot?.pick,
    }),
    [bot, project],
  )
  const choice = useMemo(() => {
    if (!assignment) return savedChoice ?? defaultChoice ?? inherited

    return (
      botAgent && {
        runtimeId: botAgent.id,
        pick: savedChoice?.runtimeId === botAgent.id ? savedChoice.pick : botPick,
      }
    )
  }, [assignment, botAgent, botPick, savedChoice, defaultChoice, inherited])
  const selected = assignment
    ? botAgent
    : selectAgent(eligible, choice, Boolean(host), owner, error)

  return { choice, selected }
}

export function useNewConversationRuntime(teamId?: string) {
  const catalog = useRuntimeInstances(teamId)
  const runtimeQuotas = useRuntimeQuotas(teamId)
  const localState = useLocalRuntimeState()
  // A computer that holds several accounts for one provider tells its agents apart by account.
  const listed = useAccountLabelledInstances(catalog.instances)
  const instances = teamId
    ? [...listed, ...pendingLocalAgents(localState, catalog.instances)]
    : listed
  const userId = useCurrentUser()?.id
  const codeHost = useCodeHost()
  const { data: cloud } = useCloud(teamId)
  const accounts = chatAccounts(instances, 'workspace')
  // Project work needs a ready checkout, so only a plain Task can wait for the plan's Computer.
  const options = codeHost ? accounts : withPlanAccount(accounts, planAccount(cloud))
  const store = useChoiceStore(teamId, userId)
  const { host, project, assignment, savedChoice, save } = store
  const { choice, selected } = useSelection(
    store,
    options,
    newChatChoiceKey(teamId, userId),
    catalog.error,
  )
  // A named key selects its computer's runtime and keeps a separate billing identity.
  const runtime =
    selected?.apiKeyOf && !selected.computerPending
      ? instances.find((instance) => instance.id === selected.apiKeyOf?.runtimeId)
      : selected

  // Pin the first visible selection until the draft is sent or explicitly discarded.
  useLayoutEffect(() => {
    if (savedChoice) return
    if (!host) {
      if (userId && selected && !catalog.error) save(choice ?? { runtimeId: selected.id })

      return
    }
    const { draft } = host

    if (!draft || draft.bot || !project || draft.inheritCheckout || draft.launching) return
    if (choice) save(choice)
    else if (selected && ready(selected)) save({ runtimeId: selected.id })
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
    newConversationSessionConfig: sessionConfig(selected, choice),
    pickNewConversationSessionConfig,
    newConversationProviderConnectionId: selected?.apiKeyOf?.connectionId,
    runtimeInstances: instances,
    runtimeInstancesLoading: catalog.loading && instances.length === 0,
    runtimeInstancesError: catalog.error,
    selectConversationRuntime,
    runtimeQuotas,
  }
}
