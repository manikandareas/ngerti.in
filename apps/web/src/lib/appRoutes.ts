// The single source of truth for the app's URL vocabulary — the producer
// (`pageLocationForNavigation`) and parser (`navigationFromAppPath`) live here
// and nowhere else. A provider section page is one PROVIDER_SECTIONS row that
// serves both directions; appRoutes.test.ts locks produce∘parse∘produce as a
// fixed point over the route table.
//
// Runtime imports must stay free of React so this module remains loadable under
// plain `node --test` (no JSX).
import {
  agentSession,
  emptyNavigation,
  githubInstallationFromId,
  githubRepositoryFromPath,
  splitAppPath,
} from './app-routes/parseShared.ts'
import { pageLocationForNavigation } from './app-routes/producer.ts'
import { connectorsNavigation } from './app-routes/providerParse.ts'
import { parseDesktopFilter } from './desktopScreens.ts'

import type { Scope } from '../types'
import type { NavigationSnapshot } from './app-routes/types.ts'

export { detailKindFromUrlSegment, activeKeyForDetailKind } from './app-routes/detailKinds.ts'
export { pageLocation, pathSegment } from './app-routes/sections.ts'
export {
  CLOUDFLARE_DETAIL_ACTIVE,
  CONNECTOR_INFO_LABELS,
  CONNECTOR_INFO_PROVIDERS,
  DEFAULT_GITHUB_NAV,
  DEFAULT_KEY,
  DEFAULT_REPO_PROVIDER,
} from './app-routes/types.ts'
export {
  emptyNavigation,
  githubInstallationFromId,
  githubRepositoryFromPath,
  pageLocationForNavigation,
}
export type {
  AwsResourceDetailRef,
  AwsS3Detail,
  CloudflareResourceDetailRef,
  ConnectorDetailRef,
  ConnectorInfoProvider,
  LinearNavState,
  LinearTeamRef,
  NgertiinDashboardRef,
  GrafanaSelection,
  NavigationSnapshot,
  PageLocation,
  RepoProvider,
  SshTerminalLocation,
} from './app-routes/types.ts'

/**
 * Path segments that follow `/teams/<id>/agent/` and are *pages*, not agent
 * session ids. Anything not listed here is read as a session id — by this
 * parser and, more importantly, by the mention parser in `atlasLinkMention`,
 * which sees these links first. A page added below without being added here
 * would resolve to the Agent page instead (that bug shipped once for Skills).
 */
export const AGENT_SUBPAGE_SEGMENTS = new Set(['memories', 'skills', 'archived'])

/**
 * True when `path` is a page's bare address — it carries no navigation state
 * beyond the page itself. A chat (`/agent/<sessionId>`) and a filtered view
 * (`/agent/skills/<name>`) are not bare even though their `active` key is the
 * same as the section page's. Callers pair this with their own notion of which
 * pages are permanent sidebar rows.
 */
export function isBarePagePath(path: string): boolean {
  const navigation = navigationFromAppPath(path)

  if (!navigation) return false

  return (
    pageLocationForNavigation(emptyNavigation(navigation.scope, navigation.active)).href ===
    pageLocationForNavigation(navigation).href
  )
}

export function navigationFromAppPath(path: string): NavigationSnapshot | null {
  const parts = splitAppPath(path)

  if (!parts) return null
  const { segs, query } = parts

  if (segs[0] !== 'teams' || !segs[1]) return null
  const teamId = segs[1]
  const rest = segs.slice(2)
  const teamScope: Scope = { kind: 'team', teamId }

  if (rest.length === 0 || rest[0] === 'home') return emptyNavigation(teamScope, 'team.chats')

  switch (rest[0]) {
    case 'agents':
      return emptyNavigation(teamScope, 'team.agents')
    case 'new':
      return emptyNavigation(teamScope, 'team.new-tab')
    case 'agent': {
      if (rest[1] === 'memories') return emptyNavigation(teamScope, 'team.agent-memories')
      if (rest[1] === 'archived') return emptyNavigation(teamScope, 'team.archived-chats')
      if (rest[1] === 'skills') {
        return emptyNavigation(teamScope, 'team.agent-skills', rest[2] ? { filter: rest[2] } : {})
      }

      return emptyNavigation(teamScope, 'team.agent', rest[1] ? agentSession(rest[1], query) : {})
    }
    case 'plans':
      return emptyNavigation(teamScope, 'team.inbox')
    case 'triggers':
      return emptyNavigation(teamScope, 'team.inbox')
    case 'inbox':
      return emptyNavigation(teamScope, 'team.inbox')
    case 'board': {
      const boardFilter = [rest[1], rest[2]].filter(Boolean).join('/')

      return emptyNavigation(teamScope, 'team.board', boardFilter ? { filter: boardFilter } : {})
    }
    // Legacy: the Chats page merged into Agent, which now carries the
    // conversation list beside the chat. Links out there — shared URLs, older
    // clients — still resolve; nothing produces this path any more.
    case 'chats':
      return emptyNavigation(teamScope, 'team.agent', rest[1] ? { agentSessionId: rest[1] } : {})
    case 'audit':
      return emptyNavigation(teamScope, 'team.audit')
    case 'files': {
      const sessionId = query.get('task') ?? ''
      const messageId = query.get('message')

      return emptyNavigation(teamScope, 'team.files', {
        filter: query.get('path') || undefined,
        ...(/^[A-Za-z0-9_-]{1,200}$/.test(sessionId) && (!messageId || messageId.length <= 256)
          ? { fileSource: { sessionId, ...(messageId ? { messageId } : {}) } }
          : {}),
      })
    }
    case 'artifacts':
      return emptyNavigation(teamScope, 'team.artifact', { filter: rest[1] })
    case 'terminal':
      return emptyNavigation(teamScope, 'team.new-tab')
    case 'desktop':
      // Only a Box desktop has an address: a session's display opens as its conversation's
      // own dock tab, never from a path. Anything else lands on the Boxes, on Agents.
      return rest[1] && parseDesktopFilter(rest[1]).kind === 'box'
        ? emptyNavigation(teamScope, 'team.desktop', { filter: rest[1] })
        : emptyNavigation(teamScope, 'team.agents')
    case 'browser':
      return emptyNavigation(teamScope, `team.${rest[0]}`, {
        browserUrl: query.get('url') || undefined,
      })
    case 'monitoring':
      return emptyNavigation(teamScope, 'team.new-tab')
    // Legacy scheduling pages now live inside their conversations.
    case 'schedule':
      return emptyNavigation(teamScope, 'team.inbox')
    case 'architecture':
    case 'designs':
    case 'cost-management':
    case 'dashboards':
    case 'observability':
    case 'repository':
    case 'linear':
    case 'compliance':
    case 'k8s':
    case 'infra':
      return emptyNavigation(teamScope, 'team.new-tab')
    case 'settings': {
      if (rest[1] === 'members') return emptyNavigation(teamScope, 'team.members')
      // Legacy: connectors used to live under /settings/integrations.
      if (rest[1] === 'integrations') return connectorsNavigation(teamId, rest.slice(2), query)

      return emptyNavigation(teamScope, 'team.integrations')
    }
    case 'connectors':
      return connectorsNavigation(teamId, rest.slice(1), query)
  }

  return null
}

/** The team a path belongs to, or null for non-team paths. */
export function teamIdFromAppPath(path: string): string | null {
  const parts = splitAppPath(path)

  if (!parts) return null

  return parts.segs[0] === 'teams' && parts.segs[1] ? parts.segs[1] : null
}
