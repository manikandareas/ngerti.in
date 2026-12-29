import { UsersRound } from 'lucide-react'

import { t } from '../../i18n'

import { ChatIcon } from './channelParts'

import type { ComponentProps, ReactNode } from 'react'

export function ChannelEmptyState({
  faces,
  title,
  bot,
  awaitingSetup,
  preparingFirstReply,
  firstReplyFailed,
  banner,
}: {
  faces: ComponentProps<typeof ChatIcon>['faces']
  title: string
  bot: boolean
  awaitingSetup?: boolean
  preparingFirstReply: boolean
  firstReplyFailed: boolean
  /** A line for the Bot's owner, in the intro's column, 16px under it (the gap and pt-1). */
  banner?: ReactNode
}) {
  // A local welcome until a runtime can answer. Never put it in the Bot's history.
  if (bot && awaitingSetup && !preparingFirstReply && !firstReplyFailed) {
    return (
      <div className="space-y-4 py-5">
        <div className="cb cb-in cb-bot chat-redesign-post flex items-end gap-2">
          <ChatIcon faces={faces} title={title} size={28} />
          <div className="cb-bubble cb-has-tail max-w-[min(85%,26rem)] space-y-1 px-3 py-2 text-[14px] leading-relaxed">
            <p className="font-medium">{t('Hi, I’m {name}!', { name: title })}</p>
            <p>
              {t(
                'I can help you plan a project, organize tasks, or follow up on work. What would you like to tackle first?',
              )}
            </p>
          </div>
        </div>
        {banner}
      </div>
    )
  }

  return (
    <div className="flex flex-col items-center gap-3 py-10 text-center">
      {bot ? (
        <ChatIcon faces={faces} title={title} size={64} />
      ) : (
        <UsersRound className="size-9 text-tertiary" />
      )}
      <div className="text-lg font-semibold leading-snug text-main">{title}</div>
      {bot ? (
        <div className="max-w-[480px] space-y-3 text-[13px] leading-relaxed text-secondary">
          <p>
            {t(
              'This is your conversation with {name}. Talk about what you want help with, and shape how you work together.',
              { name: title },
            )}
          </p>
          {!preparingFirstReply &&
            (firstReplyFailed ? (
              <p>{t('The first reply could not be sent. Send a message to try again.')}</p>
            ) : (
              <p>
                {t('You can start by telling {name} what you would like to do.', {
                  name: title,
                })}
              </p>
            ))}
        </div>
      ) : (
        <div className="max-w-[560px] text-[13px] leading-relaxed text-secondary">
          {t(
            'Everyone in this group can read your messages. Use Share to add members. Mention one Bot with @ to choose who replies.',
          )}
        </div>
      )}
      {!bot && faces && faces.length > 0 && (
        <div className="flex flex-wrap justify-center gap-2 text-[12px] text-tertiary">
          {faces.map((face) => (
            <span key={face.id} className="flex items-center gap-1">
              <ChatIcon faces={[face]} title={face.name} size={16} />
              {face.name}
            </span>
          ))}
        </div>
      )}
      {banner && <div className="w-full max-w-[480px] pt-1">{banner}</div>}
    </div>
  )
}
