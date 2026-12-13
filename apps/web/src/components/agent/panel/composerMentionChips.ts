import { codeReferenceChip } from './codeReferences'
import type { CodeReference } from './codeReferences'
import { renderMentionChip } from '../../../lib/atlasLinkMention'

import { sessionMentionUrl } from './composerMention'

import type { AgentCredentialOptions } from '../../../api/agent-credential-types'
import type { AgentConversation, AgentMessageMention } from '../../../api/agent-types'
import type { Project } from '../../../lib/projectRegistry'
import { ATLAS_WEB_BASE_URL } from '../../../lib/webBaseUrl'
import type { TeamMember } from '../../../types'

export const MENTION_ATTR = 'data-mention-user-id'

/** What a send carries besides its text: the teammates its chips mention.
 *  It answers whether it took the draft: false is a refusal, and the composer
 *  keeps the text, attachments and folder chips for another try. */
export type ComposerSend = (
  text: string,
  filePaths: string[],
  mentions?: AgentMessageMention[],
  options?: { mode?: 'queue'; imageThumbs?: Readonly<Record<string, string>> },
) => boolean

/** The teammates the editor's chips mention, once each, named as the chip shows them. */
export function mentionedMembers(el: HTMLElement | null): AgentMessageMention[] {
  const chips = el?.querySelectorAll<HTMLElement>(`[${MENTION_ATTR}]`) ?? []
  const byId = new Map<string, string>()

  for (const chip of chips) {
    const id = chip.getAttribute(MENTION_ATTR)
    const name = chip.textContent?.replace(/^@/, '') ?? ''

    if (id && name && !byId.has(id)) byId.set(id, name)
  }

  return [...byId].map(([id, displayName]) => ({ id, displayName }))
}

export type MentionOption =
  | CodeReference
  | { kind: 'member'; member: TeamMember }
  | { kind: 'device'; device: AgentCredentialOptions['devices'][number] }
  | { kind: 'bot' | 'flow' | 'code'; session: AgentConversation; detail?: string }
  | { kind: 'project'; project: Project; detail: string }

/** A chip that sends as its `@Name` text; a teammate's also carries their id. */
export function nameChip(name: string, userId?: string): HTMLElement {
  const chip = document.createElement('span')

  chip.contentEditable = 'false'
  if (userId) chip.setAttribute(MENTION_ATTR, userId)
  chip.className = 'rounded px-0.5 font-medium text-primary bg-state-selected'
  chip.textContent = `@${name}`

  return chip
}

export function optionKey(option: MentionOption): string {
  switch (option.kind) {
    case 'file':
    case 'model':
    case 'skill':
    case 'pull':
    case 'connector':
    case 'tool':
      return option.kind + ':' + option.value
    case 'member':
      return option.member.id
    case 'device':
      return option.device.deviceId
    case 'project':
      return option.project.id
    case 'bot':
    case 'flow':
    case 'code':
      return option.session.sessionId
  }
}

// Preserve the exact addressee through draft restore and retry, even after a rename.
export function optionChip(
  option: MentionOption,
  teamId: string,
  chatAgentIds: string[] = [],
): HTMLElement {
  switch (option.kind) {
    case 'file':
    case 'model':
    case 'skill':
    case 'pull':
    case 'connector':
    case 'tool':
      return codeReferenceChip(option.kind, option.value)
    case 'member':
      return nameChip(option.member.name || option.member.email, option.member.id)
    case 'device':
      return nameChip(option.device.label)
    case 'project':
      return renderMentionChip(
        ATLAS_WEB_BASE_URL +
          '/teams/' +
          encodeURIComponent(teamId) +
          '/projects/' +
          encodeURIComponent(option.project.id),
      )
    case 'bot':
    case 'flow':
    case 'code': {
      const { sessionId, title } = option.session
      const url = sessionMentionUrl(teamId, sessionId)

      if (option.kind !== 'bot' || !chatAgentIds.includes(sessionId)) return renderMentionChip(url)
      const chip = nameChip(title || sessionId)

      chip.dataset.atlasUrl = url + '?mention=bot'

      return chip
    }
  }
}
