import {
  EMPTY_CREDENTIAL_ACCESS,
  EMPTY_CREDENTIAL_OPTIONS,
} from '../components/agent/panel/constants'
import type { ConversationAccessState } from '../api'
import type { AtlasTeam, UserInfo } from '../types'

export const TEAM = 'secondary-sidebar-gallery'
export const USER: UserInfo = {
  id: 'gallery-user',
  name: 'Alex Morgan',
  username: 'alex',
  email: 'alex@example.invalid',
}
export const TEAM_INFO: AtlasTeam = { id: TEAM, name: 'Studio North', role: 'ADMINISTRATOR' }
export const BOT = 'gallery-bot'
export const DM = 'gallery-dm'
export const GROUP = 'gallery-group'
export const TASK = 'gallery-task'
export const BOT_TASK = 'gallery-bot-task'
const NOW = Date.now()

export const iso = (minutes = 0) => new Date(NOW - minutes * 60_000).toISOString()
export const member = { ...USER, role: 'ADMINISTRATOR', joinedAt: iso(50000) }
export const teammates = [
  { id: 'gallery-jamie', name: 'Jamie Chen', username: 'jamie', email: 'jamie@example.invalid' },
  { id: 'gallery-priya', name: 'Priya Raman', username: 'priya', email: 'priya@example.invalid' },
  { id: 'gallery-sam', name: 'Sam Okafor', username: 'sam', email: 'sam@example.invalid' },
].map((person) => ({ ...person, role: 'EDITOR' as const, joinedAt: iso(20000) }))
// Who each chat is shared with, changed by the Share card.
const accessStates = new Map<string, ConversationAccessState>()

export function accessOf(id: string) {
  if (!accessStates.has(id))
    accessStates.set(id, {
      participants: [{ ...USER, isOwner: true, role: 'owner' }],
      generalAccess: 'none',
    })

  return accessStates.get(id)!
}
export function setAccess(id: string, change: Partial<ConversationAccessState>) {
  accessStates.set(id, { ...accessOf(id), ...change })

  return accessOf(id)
}
export const credentialOptions = {
  ...EMPTY_CREDENTIAL_OPTIONS,
  githubInstallations: [
    {
      installationId: 'demo-github',
      accountLogin: 'studio-north',
      accountType: 'Organization' as const,
    },
  ],
  devices: [{ deviceId: 'demo-box', label: 'Studio Box', platform: 'linux', available: true }],
  composioConnections: [{ id: 'demo-notion', label: 'Notion', logo: '', scope: 'team' as const }],
}
export const credentialSelection = {
  ...EMPTY_CREDENTIAL_ACCESS,
  githubInstallationIds: ['demo-github'],
  deviceIds: ['demo-box'],
}
