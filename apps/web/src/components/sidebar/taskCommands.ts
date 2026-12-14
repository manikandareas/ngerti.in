import type { ContextMenuItem } from '../ContextMenu'
import {
  Archive,
  Bell,
  BellOff,
  Bot,
  LogOut,
  Pin,
  PinOff,
  Unlink,
  CheckCircle,
  Clock,
  FolderInput,
} from 'lucide-react'
import { api } from '../../api'
import { t } from '../../i18n'
import { leaveSession } from '../agent/channelPeople'
import { makeBot } from '../channels/botChannel'
import { toast } from '../ui/toast'
import { canBecomeBot } from './make-bot'
import type { Item } from './types'

import { useSidebarItemMenu } from './useSidebarItemMenu.ts'

export function projectCommands({
  menu,
  onCustomSnooze,
  projectActions,
  projectTargets,
  organization,
  snoozed,
  organize,
}: ReturnType<typeof useSidebarItemMenu>): ContextMenuItem[] {
  return [
    ...(menu.item.projectId && !menu.item.readOnlyChat
      ? [
          {
            key: 'project-pin',
            label: organization?.pinned ? t('Unpin') : t('Pin'),
            icon: organization?.pinned ? PinOff : Pin,
            onSelect: () => organize({ pinned: !organization?.pinned }),
          },
          {
            key: 'project-snooze',
            label: snoozed ? t('Unsnooze task') : t('Snooze task for 1 day'),
            icon: Clock,
            onSelect: () =>
              organize({
                snoozedUntil: snoozed ? null : new Date(Date.now() + 86_400_000).toISOString(),
              }),
          },
          ...(!snoozed
            ? [
                {
                  key: 'project-hour',
                  label: t('Snooze 1h'),
                  icon: Clock,
                  onSelect: () =>
                    organize({ snoozedUntil: new Date(Date.now() + 3600000).toISOString() }),
                },
                {
                  key: 'project-indefinite',
                  label: t('Snooze until new activity'),
                  icon: Clock,
                  onSelect: () => organize({ snoozedUntil: '9999-12-31T23:59:59.000Z' }),
                },
                ...(onCustomSnooze
                  ? [
                      {
                        key: 'project-custom',
                        label: t('Snooze until…'),
                        icon: Clock,
                        onSelect: () => onCustomSnooze(menu.item),
                      },
                    ]
                  : []),
              ]
            : []),
        ]
      : []),
    ...(projectActions && menu.item.projectId
      ? [
          {
            key: 'project-settle',
            label: organization?.settledAt ? t('Reopen task') : t('Settle task'),
            icon: CheckCircle,
            onSelect: () => organize({ settled: !organization?.settledAt }),
          },
          ...(organization?.settledAt &&
          organization.settlementStatus !== 'ready' &&
          organization.settlementStatus
            ? [
                {
                  key: 'project-settle-check',
                  label: t('Check settle actions'),
                  icon: CheckCircle,
                  onSelect: () => organize({ settled: true }),
                },
              ]
            : []),
          {
            key: 'project-detach',
            label: t('Remove from project'),
            icon: Unlink,
            onSelect: () => organize({ projectId: null }),
          },
        ]
      : []),
    ...projectTargets.map((project) => ({
      key: 'move-project-' + project.id,
      label: t('Move to {name}', { name: project.name }),
      icon: FolderInput,
      onSelect: () => organize({ projectId: project.id }),
    })),
  ]
}

export function membershipCommands({
  menu,
  teamId,
  archiveChat,
  confirmArchiveBot,
  confirmLeaveTask,
  channel,
  noun,
  sessionId,
  viewerId,
  isChief,
}: ReturnType<typeof useSidebarItemMenu>): ContextMenuItem[] {
  return [
    ...(!channel && menu.item.key.startsWith('agent-session:') && menu.item.watching !== undefined
      ? [
          {
            key: 'watch',
            label: menu.item.watching
              ? noun === 'bot'
                ? t('Unwatch Bot')
                : t('Unwatch task')
              : noun === 'bot'
                ? t('Watch Bot')
                : t('Watch task'),
            icon: menu.item.watching ? BellOff : Bell,
            onSelect: () => watchChat(menu.item, teamId),
          },
        ]
      : []),
    // A Task becomes a Bot from its row too, as from its session's menu; a sub-task does not.
    ...(canBecomeBot(menu.item)
      ? [
          {
            key: 'make-bot',
            label: t('Make this a Bot'),
            icon: Bot,
            onSelect: () => void makeBot(teamId, sessionId),
          },
        ]
      : []),
    // A group chat is left, by its owner too; it outlives whoever leaves it.
    ...(noun === 'chat'
      ? [
          {
            key: 'leave',
            label: t('Leave chat'),
            icon: LogOut,
            onSelect: () =>
              void leaveSession(sessionId, teamId, viewerId).catch((err: unknown) =>
                toast.apiError(t('Could not leave chat'), err),
              ),
          },
        ]
      : []),
    // So is someone else's Task; leaving may cost access, so it asks first.
    ...(noun === 'task' && menu.item.leavable
      ? [
          {
            key: 'leave',
            label: t('Leave task'),
            icon: LogOut,
            onSelect: () => confirmLeaveTask(sessionId),
          },
        ]
      : []),
    ...(!isChief &&
    noun !== 'chat' &&
    menu.item.key.startsWith('agent-session:') &&
    // Someone else's Task is archived for you alone.
    (!menu.item.readOnlyChat || menu.item.managedChat || menu.item.leavable)
      ? [
          {
            key: 'archive',
            label: ARCHIVE[noun](),
            icon: Archive,
            // A Bot goes with its chat; the server archives both. Its Task row
            // reads as a Task, so it asks first.
            onSelect: () =>
              menu.item.task && menu.item.bot
                ? confirmArchiveBot(sessionId)
                : void archiveChat(sessionId),
          },
        ]
      : []),
  ]
}

// The sidebar's poll picks the new state up; nothing to refresh by hand.
function watchChat(item: Item, teamId: string) {
  const watching = !item.watching

  api
    .agentSetConversationWatched(item.key.slice('agent-session:'.length), watching, teamId)
    .catch((err: unknown) => {
      const bot = Boolean(item.bot || item.botChannelOf)

      toast.apiError(
        bot
          ? watching
            ? t('Could not watch Bot')
            : t('Could not unwatch Bot')
          : watching
            ? t('Could not watch task')
            : t('Could not unwatch task'),
        err,
      )
    })
}
const ARCHIVE = {
  task: () => t('Archive Task'),
  bot: () => t('Archive Bot'),
}
