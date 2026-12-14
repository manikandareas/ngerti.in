import type { ContextMenuItem } from '../ContextMenu'
import { request, withQuery } from '../../workspace-request'
import {
  Crown,
  Hash,
  Link2,
  Pencil,
  RefreshCw,
  SmilePlus,
  Pin,
  PinOff,
  Star,
  StarOff,
  Unlink,
} from 'lucide-react'
import { t } from '../../i18n'
import { openChangeBotAvatar } from '../../lib/changeBotAvatar'
import { copyLinkWithFeedback } from '../../lib/copyLink'
import { queryKeys } from '../../lib/query/keys'
import { agentSessionUrl } from '../agent/sessionUrl'
import { toast } from '../ui/toast'
import type { AgentConversation } from '../../api/agent-types'

import { useSidebarItemMenu } from './useSidebarItemMenu.ts'

export function conversationCommands({
  menu,
  teamId,
  canFavorite,
  favoriteMatch,
  toggleFavorite,
  unlinkChat,
  renameChat,
  onChangeChief,
  noun,
  pinLabel,
  unpinLabel,
  sessionId,
  client,
  botId,
  isChief,
  canChangeChief,
}: ReturnType<typeof useSidebarItemMenu>): ContextMenuItem[] {
  return [
    ...(!menu.item.projectId && canFavorite(menu.item)
      ? [
          favoriteMatch(menu.item)
            ? {
                key: 'unfavorite',
                label: unpinLabel,
                icon: noun === 'task' ? StarOff : PinOff,
                onSelect: () => toggleFavorite(menu.item),
              }
            : {
                key: 'favorite',
                label: pinLabel,
                icon: noun === 'task' ? Star : Pin,
                onSelect: () => toggleFavorite(menu.item),
              },
        ]
      : []),
    ...(menu.item.key.startsWith('agent-session:')
      ? [
          {
            key: 'copy-link',
            label: t('Copy link'),
            icon: Link2,
            onSelect: () =>
              copy(agentSessionUrl(teamId, menu.item.key.slice('agent-session:'.length)), 'Link'),
          },
          {
            key: 'copy-session-id',
            label: COPY_ID[noun](),
            icon: Hash,
            onSelect: () => copy(sessionId, noun),
          },
          ...(menu.item.readOnlyChat
            ? []
            : [
                {
                  key: 'rename',
                  label: RENAME[noun](),
                  icon: Pencil,
                  // A Bot's chat is named after the Bot, so its Rename names the Bot.
                  onSelect: () => renameChat(menu.item.botChannelOf ?? sessionId, menu.item.label),
                },
                ...(menu.item.projectId &&
                noun === 'task' &&
                client
                  .getQueryData<AgentConversation[]>(queryKeys.agentSessions(teamId))
                  ?.some((row) => row.sessionId === sessionId && row.isOwner && !row.archivedAt)
                  ? [
                      {
                        key: 'regenerate',
                        label: t('Regenerate title on next reply'),
                        icon: RefreshCw,
                        onSelect: async () => {
                          try {
                            await request(
                              withQuery(
                                '/agent/conversations/' + encodeURIComponent(sessionId) + '/title',
                                { teamId },
                              ),
                              'PATCH',
                              { action: 'regenerate' },
                            )
                            toast.info(
                              t(
                                'A new title was requested for the next reply. Renaming the task cancels it.',
                              ),
                            )
                          } catch (error) {
                            toast.apiError(t('Could not request a new title'), error)
                          }
                        },
                      },
                    ]
                  : []),
                // A Bot's chat wears the Bot's face, so its row changes the Bot's.
                ...(noun === 'bot'
                  ? [
                      ...(canChangeChief
                        ? [
                            {
                              key: 'chief-of-staff',
                              label: isChief
                                ? t('Change Chief of Staff…')
                                : t('Make Chief of Staff'),
                              icon: Crown,
                              onSelect: () => onChangeChief?.(isChief ? undefined : botId),
                            },
                          ]
                        : []),
                      {
                        key: 'change-avatar',
                        label: t('Change avatar'),
                        icon: SmilePlus,
                        onSelect: () =>
                          openChangeBotAvatar({
                            teamId,
                            botId: menu.item.botChannelOf ?? sessionId,
                            title: menu.item.label,
                          }),
                      },
                    ]
                  : []),
              ]),
          ...(menu.item.parentKey?.startsWith('agent-session:') && !menu.item.readOnlyChat
            ? [
                {
                  key: 'unlink',
                  label: t('Unlink from parent'),
                  icon: Unlink,
                  onSelect: () => unlinkChat(menu.item.key.slice('agent-session:'.length)),
                },
              ]
            : []),
        ]
      : []),
  ]
}

const COPY_ID = {
  task: () => t('Copy task ID'),
  bot: () => t('Copy Bot ID'),
  chat: () => t('Copy chat ID'),
}
const RENAME = {
  task: () => t('Rename task'),
  bot: () => t('Edit Bot'),
  chat: () => t('Rename chat'),
}
const COPIED = {
  Link: () => t('Link copied'),
  task: () => t('Task ID copied'),
  bot: () => t('Bot ID copied'),
  chat: () => t('Chat ID copied'),
}

function copy(value: string, what: keyof typeof COPIED) {
  void copyLinkWithFeedback(value, (text) => navigator.clipboard.writeText(text), {
    onSuccess: () =>
      toast.success(COPIED[what](), undefined, {
        timeoutMs: 1200,
        dedupe: false,
      }),
    onError: () =>
      toast.error(
        what === 'Link'
          ? t('Could not copy link')
          : what === 'chat'
            ? t('Could not copy chat ID')
            : what === 'bot'
              ? t('Could not copy Bot ID')
              : t('Could not copy task ID'),
        t('Clipboard was blocked.'),
      ),
  })
}
