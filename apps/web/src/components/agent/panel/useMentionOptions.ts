import { useQuery } from '@tanstack/react-query'
import { useCodeReferences } from './useCodeReferences'
import type { ComposerContext } from './useCodeReferences'
import { useCodeHost } from '../../../app/workspace/code/CodeContext'
import { taskMode } from '../../../app/workspace/code/workMode'
import { useProjectRegistry } from '../../../lib/projectRegistry'
import { useComputerLabel } from '../../code/useComputerLabel'
import { isBotRow } from '../../../lib/agentAvatarChoices'
import { participantsQuery, teamMembersQuery } from '../../../lib/query/team'
import { agentSessionsQuery } from '../../sidebar/agentSessions'
import { matchDevices, matchMembers, matchSessions } from './composerMention'
import type { MentionOption } from './composerMentionChips'
import type { CredentialSelectorControl } from './credentialSections'

export function useMentionOptions(
  token: string | null,
  scope?: {
    teamId: string
    sessionId?: string
    /** A chat's own people and agents: only those people are offered, and not the sender. */
    only?: { agentIds: string[]; selfId: string }
  },
  credentials?: Pick<CredentialSelectorControl, 'options' | 'value' | 'onChange'>,
  context?: ComposerContext,
) {
  const query = token?.startsWith('@') ? token.slice(1) : null
  const teamId = scope?.teamId ?? ''
  const only = scope?.only
  const channelId = only ? scope.sessionId : undefined
  const team = useQuery({ ...teamMembersQuery(teamId), enabled: Boolean(scope) })
  const access = useQuery({
    ...participantsQuery(teamId, channelId ?? ''),
    enabled: Boolean(channelId),
  })
  const chats = useQuery({ ...agentSessionsQuery(teamId), enabled: Boolean(scope) })
  const projects = useProjectRegistry(query === null ? '' : teamId)
  const computerLabel = useComputerLabel(query === null ? '' : teamId)
  const task = chats.data?.find((row) => row.sessionId === scope?.sessionId)
  const projectId = useCodeHost()?.project?.id ?? task?.workspace?.projectId
  const references = useCodeReferences(teamId, task, token, context, credentials, projectId)
  const here = channelId ? new Set(access.data?.participants.map((person) => person.id)) : null
  const members = (team.data ?? []).filter(
    (m) => !here || (here.has(m.id) && m.id !== only?.selfId),
  )
  const loading = team.isLoading || access.isLoading || chats.isLoading
  const matches: MentionOption[] = []

  if (query !== null && !loading) {
    const choices = projects.isError
      ? []
      : (projects.data ?? []).filter((row) => !row.archivedAt && !row.unregisteredAt)
    const sessions = matchSessions(
      chats.isError ? [] : (chats.data ?? []),
      query,
      scope?.sessionId,
      Number.MAX_SAFE_INTEGER,
    )
      .filter((row) => !row.archivedAt && !row.triggerRun)
      .sort(
        (a, b) =>
          Number(!!projectId && b.workspace?.projectId === projectId) -
            Number(!!projectId && a.workspace?.projectId === projectId) ||
          b.lastActiveAt.localeCompare(a.lastActiveAt),
      )
    const targets = (kind: 'bot' | 'flow' | 'code') =>
      sessions
        .filter((row) => (isBotRow(row) ? 'bot' : taskMode(row)) === kind)
        .slice(0, 5)
        .map((session): MentionOption => {
          const project = choices.find((row) => row.id === session.workspace?.projectId)
          const duplicate = sessions.some((row) => row !== session && row.title === session.title)
          const detail = [project?.name, duplicate ? session.sessionId.slice(-6) : undefined]
            .filter(Boolean)
            .join(' · ')

          return { kind, session, detail }
        })

    // Code mentions are working context only: files, apps, pull requests and other Code tasks.
    if (context) matches.push(...targets('code'))
    else
      matches.push(
        ...matchMembers(members, query).map((member): MentionOption => ({
          kind: 'member',
          member,
        })),
        ...targets('bot'),
        ...choices
          .filter((row) => row.name.toLowerCase().includes(query.toLowerCase()))
          .sort(
            (a, b) =>
              Number(b.id === projectId) - Number(a.id === projectId) ||
              b.updatedAt.localeCompare(a.updatedAt),
          )
          .slice(0, 5)
          .map((project): MentionOption => ({
            kind: 'project',
            project,
            detail:
              computerLabel(project.computer) +
              (choices.some((other) => other !== project && other.name === project.name)
                ? ' · ' + project.id.slice(-6)
                : ''),
          })),
        ...targets('code'),
        ...targets('flow'),
        ...matchDevices(credentials?.options.devices ?? [], query).map((device): MentionOption => ({
          kind: 'device',
          device,
        })),
      )
  }

  // In Code, files lead the list.
  if (context) matches.unshift(...references)
  else matches.push(...references)

  return { teamId, chats, members, matches }
}
