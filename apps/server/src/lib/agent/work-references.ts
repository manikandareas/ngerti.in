import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { readableConversationScope } from './db/access'
import { agentConversations } from './db/shared'
import type { WorkReference } from './message-metadata-parse'

// The permalink is the durable chip in drafts, queued turns and history. Derive the kind
// from current records, never from a URL parameter, a display name or client metadata.
function linksIn(text: string, teamId: string) {
  const matches: { id: string; project: boolean; addressed: boolean }[] = []

  if (!text.includes('/teams/')) return matches
  const origin = new URL(config.auth.workspaceOrigin ?? config.auth.publicBaseUrl).origin

  for (const [link] of text.matchAll(/https?:\/\/[^\s<>"'`\])]+/gu)) {
    if (matches.length === 20) break
    if (!link.startsWith(origin + '/teams/') || link.length > 2048) continue
    let end = link.length

    while (end && '.,!?:;'.includes(link[end - 1]!)) end -= 1
    const url = new URL(link.slice(0, end))
    const match = /^\/teams\/([^/]+)\/(agent|projects)\/([A-Za-z0-9_-]{1,128})\/?$/.exec(
      url.pathname,
    )

    if (!match || match[1] !== encodeURIComponent(teamId)) continue
    const project = match[2] === 'projects'
    const id = match[3]!
    const addressed = !project && url.searchParams.get('mention') === 'bot'
    const duplicate = matches.find((row) => row.id === id && row.project === project)

    if (duplicate) duplicate.addressed ||= addressed
    else matches.push({ id, project, addressed })
  }

  return matches
}

export async function resolveWorkReferences(
  teamId: string,
  viewerId: string,
  text: string,
  members?: string[],
) {
  const links = linksIn(text, teamId)
  const sessionIds = links.filter((item) => !item.project).map((item) => item.id)
  const projectIds = links.filter((item) => item.project).map((item) => item.id)
  const references: WorkReference[] = []

  if (links.length === 0) return references
  const sessions = sessionIds.length
    ? await agentConversations()
        .find(
          readableConversationScope(
            {
              sessionId: { $in: sessionIds },
              kind: { $ne: 'channel' },
              archivedAt: { $exists: false },
            },
            viewerId,
            teamId,
          ),
          { projection: { sessionId: 1, avatar: 1, 'workspace.projectId': 1 } },
        )
        .toArray()
    : []
  const accessible = new Set<string>()

  if (projectIds.length) {
    const { projects } = await import('./projects/store')
    const rows = await projects()
      .find(
        {
          _id: { $in: projectIds },
          ownerId: viewerId,
          teamId,
          unregisteredAt: null,
          archivedAt: null,
        },
        { projection: { _id: 1 } },
      )
      .toArray()

    for (const row of rows) accessible.add(row._id)
  }

  for (const { id, project, addressed } of links) {
    if (project) {
      if (accessible.has(id)) references.push({ kind: 'project', id })
      continue
    }
    const session = sessions.find((row) => row.sessionId === id)

    if (members && addressed) {
      if (!members.includes(id))
        throw new AppError(409, 'bot_unavailable', 'Choose a current Bot in this chat.')
      references.push({ kind: 'bot', id, addressed: true })
    } else if (session) {
      references.push({
        id,
        kind: session.avatar ? 'bot' : session.workspace?.projectId ? 'code' : 'flow',
      })
    }
  }

  return references
}
