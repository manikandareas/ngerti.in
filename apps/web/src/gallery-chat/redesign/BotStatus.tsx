// Bot status for the chat gallery, with a pixel touch to match the Bots' pixel faces. Prototype only.
import clsx from 'clsx'

import { Button } from '../../components/ui/button'
import { formatResetsIn } from '../../lib/runtimeQuota'

import { Face } from './BotBubble'
import { AVATAR, tint } from './bubbleTint'
import { PixelIcon } from './PixelIcon'

import type { BubbleBot } from './BotBubble'
import type { BotPresence } from '../../api/agent-types'

const PIXEL_WARNING = ['...#...', '..###..', '..#.#..', '.##.##.', '.#####.', '###.###', '#######']

/**
 * A Bot could not reply: in its own place in the chat, its face greyed, a pixel frame
 * where its bubble would be, the reason, when its usage returns, and the fixes.
 */
export function BubbleFailed({
  bot,
  text,
  resetsAt,
  onRetry,
  onSwitchRuntime,
}: {
  bot: BubbleBot
  text: string
  resetsAt?: string
  onRetry?: () => void
  onSwitchRuntime?: () => void
}) {
  const resets = formatResetsIn(resetsAt)

  return (
    <div className="cb cb-in flex items-end gap-2 pr-12" style={tint(bot.background)}>
      <span className="cb-failed-face shrink-0" style={{ width: AVATAR }}>
        <Face sender={{ kind: 'bot', bot }} />
      </span>
      <div className="cb-px-frame max-w-[26rem] px-3.5 pt-2 pb-2.5" role="alert">
        <div className="cb-failed-title flex items-center gap-1.5 text-[12.5px] font-semibold leading-5">
          <PixelIcon rows={PIXEL_WARNING} />
          {bot.name} couldn’t reply
        </div>
        <p className="mt-0.5 text-[13.5px] leading-[1.45] text-main">{text}</p>
        {resets && <p className="cb-px-meta mt-1 text-[11.5px] text-tertiary">Usage {resets}</p>}
        {(onRetry ?? onSwitchRuntime) && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {onSwitchRuntime && (
              <Button size="sm" variant="secondary" onClick={onSwitchRuntime}>
                Switch runtime
              </Button>
            )}
            {onRetry && (
              <Button size="sm" variant="ghost" onClick={onRetry}>
                Retry
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/** Same meanings as PresenceTag: green can reply, amber needs a person or a wait, red cannot run. */
function presenceLook(presence: BotPresence): { tone: 'on' | 'wait' | 'off'; label: string } {
  if (presence.state === 'online') return { tone: 'on', label: 'Online' }
  if (presence.state === 'busy') return { tone: 'on', label: 'Busy' }
  if (presence.reason === 'computer_offline') return { tone: 'off', label: 'Offline' }
  if (presence.reason === 'sign_in_required') return { tone: 'wait', label: 'Needs sign-in' }
  if (presence.reason === 'usage_limit') return { tone: 'wait', label: 'Out of usage' }

  return { tone: 'off', label: 'Unavailable' }
}

/** A Bot's presence as a pixel LED: lit when it can reply, blinking while it works, hollow when it cannot run. */
export function PixelPresence({ presence }: { presence: BotPresence }) {
  const { tone, label } = presenceLook(presence)

  return (
    <span className="flex items-center gap-1.5 px-1.5 text-[12px] text-tertiary">
      <span
        className={clsx('cb-led', `cb-led-${tone}`, presence.state === 'busy' && 'cb-led-blink')}
        aria-hidden
      />
      {label}
    </span>
  )
}
