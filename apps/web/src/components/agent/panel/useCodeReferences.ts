import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { api } from '../../../api'
import { t } from '../../../i18n'
import { checkoutPath } from '../../../app/workspace/code/codeTabs'
import { rankPaths } from '../../../lib/fuzzyPath'
import { projectFileIndex } from '../../../lib/projectRegistry'
import { workspaceBindingQueryKey, workspaceIndex } from '../../../lib/projectWorkspace'
import type { AgentConversation } from '../../../api'
import type { CodeReference } from './codeReferences'
import type { CredentialSelectorControl } from './credentialSections'
import type { AgentCommand } from '../../../lib/runtimeExecution'

export type ComposerContext = {
  commands?: readonly AgentCommand[]
}
export function useCodeReferences(
  teamId: string,
  task: AgentConversation | undefined,
  token: string | null,
  context: ComposerContext | undefined,
  credentials?: Pick<CredentialSelectorControl, 'options' | 'value'>,
  /** A new task's project: without a checkout yet, files come from the project root. */
  draftProjectId?: string,
) {
  const enabled = !!context && !!teamId && token !== null
  const query = token?.slice(1).toLowerCase() ?? ''
  const search = enabled && token?.startsWith('@')
  const skills = enabled && token?.startsWith('$')
  const workspace = task?.workspace
  const binding =
    workspace?.projectId && workspace.computer && (!workspace.state || workspace.state === 'ready')
      ? { path: workspace.path, workspaceId: workspace.workspaceId, computer: workspace.computer }
      : undefined
  const sessionId = task?.sessionId
  // One path list per checkout; every keystroke then ranks locally.
  const project = !task && draftProjectId
  const files = useQuery({
    queryKey:
      binding && sessionId
        ? [...workspaceBindingQueryKey(teamId, sessionId, binding), 'mention-index']
        : project
          ? ['project-file-index', teamId, project]
          : ['no-code-checkout'],
    enabled: search && ((!!binding && !!sessionId) || !!project),
    queryFn: async ({ signal }) =>
      (binding && sessionId
        ? await workspaceIndex(teamId, sessionId, binding, signal)
        : await projectFileIndex(teamId, project as string, signal)
      ).paths.filter(checkoutPath),
    staleTime: 30_000,
    gcTime: 5 * 60_000,
    retry: false,
  })
  const team = useQuery({
    queryKey: ['code-skills', teamId, 'team'],
    enabled: skills,
    queryFn: () => api.teamSkillsGetManifest(teamId, 'team'),
    staleTime: 30_000,
    retry: false,
  })
  const personal = useQuery({
    queryKey: ['code-skills', teamId, 'personal'],
    enabled: skills && team.isSuccess,
    queryFn: () => api.teamSkillsGetManifest(teamId, 'personal'),
    staleTime: 30_000,
    retry: false,
  })
  const ranked = useMemo(
    () => (search ? rankPaths(query, files.data ?? [], 8) : []),
    [search, query, files.data],
  )
  const matches = (...values: (string | undefined | null)[]) =>
    values.some((value) => value?.toLowerCase().includes(query))
  const options: CodeReference[] = []

  if (!enabled) return options
  if (search) {
    for (const match of ranked)
      options.push({
        kind: 'file',
        value: match.path,
        label: match.path,
        positions: match.positions,
      })
    for (const app of credentials?.options.composioConnections ?? []) {
      if (!credentials?.value.composioConnectionIds?.includes(app.id) || !matches(app.label))
        continue
      options.push({
        kind: 'connector',
        value: app.label,
        label: app.label,
        detail: app.scope === 'team' ? t('Team connection') : t('Personal connection'),
      })
    }
  }
  if (token?.startsWith('#')) {
    for (const item of task?.linkedResources ?? []) {
      if (
        item.provider !== 'github' ||
        item.kind ||
        !item.number ||
        !/^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+$/.test(item.url) ||
        !matches(item.title, item.repository, String(item.number))
      )
        continue
      options.push({
        kind: 'pull',
        value: item.url,
        label: '#' + String(item.number) + ' ' + item.title,
        detail: item.repository,
      })
    }
  }
  if (skills) {
    const used = new Set<string>()

    for (const [data, label] of [
      [team, t('Team skill')],
      [personal, t('Personal skill')],
    ] as const) {
      if (!data.isSuccess) continue
      for (const skill of data.data.skills) {
        if (used.has(skill.name) || !skill.hasSkillMd || skill.metadata?.status === 'deleted')
          continue
        used.add(skill.name)
        if (matches(skill.name, skill.displayName, skill.description))
          options.push({
            kind: 'skill',
            value: skill.name,
            label: skill.displayName || skill.name,
            detail: label,
          })
      }
    }
    // Only skills explicitly advertised by this session are inherited. Never
    // scan the browser machine or treat arbitrary slash commands as skills.
    for (const command of context.commands ?? []) {
      const skill = /^\/?skills?[:/]([A-Za-z0-9_.-]+)$/.exec(command.name)?.[1]

      if (skill && matches(skill, command.description) && !used.has(skill)) {
        used.add(skill)
        options.push({ kind: 'skill', value: skill, label: skill, detail: t('Runtime skill') })
      }
    }
  }

  return options.slice(0, 30)
}
