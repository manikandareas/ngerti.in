import { updateConversationSettings } from '@/lib/agent/db/settings-history'

import { settledCodexStopReason } from './codex-turn-settle'
import { parseSessionConfigOptions } from './session-config-options'

import type { OpenAbAcpClient } from './openab-acp-client'
import type { SessionConfigOption } from './session-config-options'
import type { TeamSession } from './team-openab-runtime'
import type { ConversationPreviewAttachment } from '@/lib/agent/db/conversation-record'
import type { SettingsChangeBy } from '@/lib/agent/db/settings-history'

/** A session's settings as the chip reads them. Scoped to the session id, so a newer session's are never overwritten. */
export async function storeSessionConfig(
  conversationId: string,
  teamId: string | undefined,
  openabSessionId: string,
  options: SessionConfigOption[],
  by: SettingsChangeBy,
  expected?: ConversationPreviewAttachment,
) {
  await updateConversationSettings(
    {
      sessionId: conversationId,
      teamId,
      'claudeCodePreview.openabSessionId': openabSessionId,
      ...(expected && {
        'claudeCodePreview.runtimeDefaults': expected.runtimeDefaults ?? { $exists: false },
        'claudeCodePreview.sessionConfig': expected.sessionConfig ?? { $exists: false },
      }),
    },
    { $set: { 'claudeCodePreview.sessionConfig': options } },
    by,
  )
}

/**
 * Store what the session runs now. The runtime changes settings on its own
 * (Claude Code turns fast mode off when the account has no extra usage), and a
 * chat started on the agent's defaults has picked none, so a chip built only
 * from picks shows wrong values or none. A busy or gone session keeps the
 * settings stored last.
 */
export async function recordSessionConfig(
  client: Pick<OpenAbAcpClient, 'getSessionConfigOptions'>,
  conversationId: string,
  teamId: string | undefined,
  openabSessionId: string,
  expected?: ConversationPreviewAttachment,
) {
  try {
    const result = await client.getSessionConfigOptions(openabSessionId)
    const options = parseSessionConfigOptions(result.configOptions)

    // What the session reports after a turn is the agent's own doing.
    if (options.length)
      await storeSessionConfig(
        conversationId,
        teamId,
        openabSessionId,
        options,
        {
          actorId: 'system',
          via: 'runtime_reported',
        },
        expected,
      )
  } catch {
    // The reply already succeeded; the chip keeps its last stored settings.
  }
}

/** A finished reply's stop reason and a refresh of the session settings chip. */
export async function settledTurn(
  client: Pick<OpenAbAcpClient, 'getSessionConfigOptions'>,
  session: TeamSession,
  result: Record<string, unknown>,
  lastTextChunk: string,
  previous?: ConversationPreviewAttachment | null,
): Promise<string> {
  // A DM reply is already public. Release the conversation while reading back
  // its settings, but discard the result if a newer pick or session won.
  const background =
    session.endpoint.provider === 'pi' &&
    session.runtime?.env?.NGERTIIN_BOT_DM &&
    previous?.openabSessionId === session.openabSessionId
      ? previous
      : undefined
  const recording = recordSessionConfig(
    client,
    session.conversationId,
    session.teamId,
    session.openabSessionId,
    background,
  )

  if (!background) await recording

  return settledCodexStopReason(session, result, lastTextChunk)
}
