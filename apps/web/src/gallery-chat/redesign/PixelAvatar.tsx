// A Bot's face with a pixel touch, for the chat gallery. Prototype only.
import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { AgentProviderIcon } from '../../components/agent/panel/icons'

import type { AgentProvider } from '../../types/runtime'

/**
 * A Bot wears its face, its runtime on a square pixel badge; a Task (no face) shows
 * its runtime's icon on a tile with stepped corners.
 */
export function PixelAvatar({
  id,
  avatar,
  background,
  provider,
  size,
  badge = true,
}: {
  id: string
  avatar?: string
  background?: string
  provider?: AgentProvider
  size: number
  /** False inside a group's tile, whose faces carry no badge. */
  badge?: boolean
}) {
  if (!avatar)
    return (
      <span
        aria-hidden
        className="cb-px-tile inline-flex shrink-0 items-center justify-center text-secondary"
        style={{ width: size, height: size }}
      >
        <AgentProviderIcon provider={provider} style={{ width: '52%', height: '52%' }} />
      </span>
    )
  const mark = Math.max(10, Math.round(size * 0.36))

  return (
    <span
      aria-hidden
      className="relative inline-flex shrink-0"
      style={{ width: size, height: size }}
    >
      <AgentAvatar
        agentId={id}
        avatar={avatar}
        avatarBackground={background}
        provider={provider}
        size={size}
        showBadge={false}
      />
      {badge && (
        <span
          className="cb-px-badge absolute -right-0.5 -bottom-0.5 flex items-center justify-center text-secondary"
          style={{ width: mark, height: mark }}
        >
          <AgentProviderIcon provider={provider} style={{ width: '100%', height: '100%' }} />
        </span>
      )}
    </span>
  )
}
