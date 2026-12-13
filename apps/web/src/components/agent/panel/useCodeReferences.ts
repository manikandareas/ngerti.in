import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { api } from '../../../api'
import { t } from '../../../i18n'
import { checkoutPath } from '../../../app/workspace/code/codeTabs'
import {
  workspaceBindingQueryKey,
  workspaceFiles,
  workspaceSearch,
  workspaceTools,
} from '../../../lib/projectWorkspace'
import type { AgentConversation } from '../../../api'
import type { SessionConfigOption } from '../../../api/session-config-types'
import type { CodeReference } from './codeReferences'
import type { CredentialSelectorControl } from './credentialSections'
import type { AgentCommand } from '../../../lib/runtimeExecution'

export type ComposerContext = {
  models?: SessionConfigOption['options']
  commands?: readonly AgentCommand[]
}
export function useWorkspaceTools(
  teamId: string,
  task: AgentConversation | undefined,
  enabled: boolean,
) {
  const workspace = task?.workspace
  const sessionId = task?.sessionId
  const binding =
    workspace?.computer && workspace.projectId && task?.isOwner && !task.archivedAt
      ? { path: workspace.path, workspaceId: workspace.workspaceId, computer: workspace.computer }
      : undefined

  return useQuery({
    queryKey:
      binding && sessionId
        ? [...workspaceBindingQueryKey(teamId, sessionId, binding), 'tools']
        : ['no-code-tools'],
    enabled: !!binding && !!sessionId && enabled,
    queryFn: () => workspaceTools(teamId, sessionId!, binding!),
    retry: false,
    staleTime: 10_000,
    gcTime: 30_000,
  })
}

export function useCodeReferences(
  teamId: string,
  task: AgentConversation | undefined,
  token: string | null,
  context: ComposerContext | undefined,
  credentials?: Pick<CredentialSelectorControl, 'options' | 'value'>,
) {
  const enabled = !!context && !!teamId && token !== null
  const query = token?.slice(1).toLowerCase() ?? ''
  const search = enabled && token?.startsWith('@')
  const skills = enabled && token?.startsWith('$')
  const [debounced, setStable] = useState('')
  const stable = search && query ? debounced : ''

  useEffect(() => {
    if (!search || !query) return
    const delay = window.setTimeout(() => setStable(query), 200)

    return () => window.clearTimeout(delay)
  }, [query, search])
  const workspace = task?.workspace
  const binding =
    workspace?.projectId && workspace.computer && (!workspace.state || workspace.state === 'ready')
      ? { path: workspace.path, workspaceId: workspace.workspaceId, computer: workspace.computer }
      : undefined
  const sessionId = task?.sessionId
  const files = useQuery({
    queryKey:
      binding && sessionId
        ? [...workspaceBindingQueryKey(teamId, sessionId, binding), 'mention', stable]
        : ['no-code-checkout'],
    enabled: search && !!binding && !!sessionId && stable === query,
    queryFn: async ({ signal }) => {
      if (!binding || !sessionId) return []
      const entries = stable
        ? (await workspaceSearch(teamId, sessionId, stable, binding, false, signal)).entries
        : (await workspaceFiles(teamId, sessionId, '', binding)).entries.map((row) => ({
            ...row,
            path: row.name,
          }))

      return entries
        .filter((item) => item.kind === 'file' && checkoutPath(item.path))
        .slice(0, 6)
        .map((item) => item.path)
    },
    staleTime: 8_000,
    gcTime: 30_000,
    retry: false,
  })
  const tools = useWorkspaceTools(teamId, task, search && stable === query && query.length >= 2)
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
  const matches = (...values: (string | undefined | null)[]) =>
    values.some((value) => value?.toLowerCase().includes(query))
  const options: CodeReference[] = []

  if (!enabled) return options
  if (search) {
    if (stable === query && !files.isError)
      for (const path of files.data ?? [])
        options.push({ kind: 'file', value: path, label: path, detail: t('Current checkout') })
    for (const model of (context.models ?? [])
      .filter((item) => matches(item.value, item.name))
      .slice(0, 5))
      options.push({
        kind: 'model',
        value: model.value,
        label: model.name,
        detail: t('Reference only'),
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
  if (search && tools.isSuccess && query.length >= 2) {
    const needle = query.replace(/^tool[:/]?/, '')

    for (const name of tools.data.tools
      .filter((name) => name.toLowerCase().includes(needle))
      .slice(0, 6))
      options.push({
        kind: 'tool',
        value: name,
        label: name,
        detail: t('MCP tool · Reference only'),
      })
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
