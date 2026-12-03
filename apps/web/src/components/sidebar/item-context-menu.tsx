import { useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  ArrowDown,
  Bell,
  BellOff,
  Bot,
  Crown,
  Hash,
  Link2,
  LogOut,
  Pencil,
  SmilePlus,
  Pin,
  PinOff,
  Star,
  StarOff,
  Unlink,
  CheckCircle,
  Clock,
  FolderInput,
} from 'lucide-react'

import { api } from '../../api'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { openChangeBotAvatar } from '../../lib/changeBotAvatar'
import { copyLinkWithFeedback } from '../../lib/copyLink'
import { queryKeys } from '../../lib/query/keys'
import { organizeProjectTask } from '../../lib/projectRegistry'
import { projectMatchesRuntime } from '../../lib/taskProjects'
import { leaveSession } from '../agent/channelPeople'
import { agentSessionUrl } from '../agent/sessionUrl'
import { makeBot } from '../channels/botChannel'
import { applyChange } from '../channels/agentChanges'
import { ContextMenu } from '../ContextMenu'
import { toast } from '../ui/toast'

import { setListedChiefOfStaff } from './agentSessions'
import { canBecomeBot } from './make-bot'

import type { Item, ItemMenuRequest } from './types'
import type { AgentConversation } from '../../api/agent-types'
import type { SidebarFavorite } from '../../lib/sidebarFavorites'
import type { Project } from '../../lib/projectRegistry'

export function SidebarItemContextMenu({
  menu,
  teamId,
  onClose,
  canFavorite,
  favoriteMatch,
  toggleFavorite,
  archiveChat,
  confirmArchiveBot,
  confirmLeaveTask,
  unlinkChat,
  renameChat,
}: {
  menu: ItemMenuRequest
  teamId: string
  onClose: () => void
  canFavorite: (item: Item) => boolean
  favoriteMatch: (item: Item) => SidebarFavorite | undefined
  toggleFavorite: (item: Item) => void
  renameChat: (sessionId: string, title: string) => void
  archiveChat: (sessionId: string) => Promise<void>
  confirmArchiveBot: (sessionId: string) => void
  confirmLeaveTask: (sessionId: string) => void
  unlinkChat: (sessionId: string) => Promise<void>
}) {
  // A Bot's channel shares its pin controls with the Bot row.
  const channel = menu.item.channel === true
  // A Bot is a Bot in either section (its chat or itself); otherwise a Task or a group chat.
  const noun = menu.item.bot || menu.item.botChannelOf ? 'bot' : channel ? 'chat' : 'task'
  const pinLabels = {
    bot: [t('Pin Bot'), t('Unpin Bot')],
    chat: [t('Pin chat'), t('Unpin chat')],
    task: [t('Add to Favorites'), t('Remove from Favorites')],
  }
  const [pinLabel, unpinLabel] = pinLabels[noun]
  const sessionId = menu.item.key.slice('agent-session:'.length)
  const viewerId = useCurrentUser()?.id ?? ''
  const client = useQueryClient()
  const botId = menu.item.botChannelOf ?? sessionId
  // The channel row has its own owner and identity; role changes must target the owned Bot.
  const bot =
    noun === 'bot'
      ? client
          .getQueryData<AgentConversation[]>(queryKeys.agentSessions(teamId))
          ?.find((row) => row.sessionId === botId)
      : undefined
  const canChangeChief = bot?.isOwner === true && !!bot.avatar && !bot.kind && !bot.parentSessionId
  const isChief = bot?.isChiefOfStaff === true
  const projectActions =
    noun === 'task' &&
    !menu.item.readOnlyChat &&
    menu.item.key.startsWith('agent-session:') &&
    menu.item.taskState !== 'working' &&
    menu.item.dot !== 'waiting'
  const projectTargets =
    projectActions && menu.item.taskRuntimeId
      ? (client.getQueryData<Project[]>(queryKeys.projects(teamId)) ?? []).filter(
          (project) =>
            !project.archivedAt &&
            project.id !== menu.item.projectId &&
            projectMatchesRuntime(project, menu.item.taskRuntimeId!),
        )
      : []
  const organization = menu.item.projectOrganization
  const snoozed = Boolean(
    organization?.snoozedUntil && Date.parse(organization.snoozedUntil) > Date.now(),
  )
  async function organize(changes: Parameters<typeof organizeProjectTask>[2]) {
    try {
      const saved = await organizeProjectTask(teamId, sessionId, changes)
      client.setQueryData<AgentConversation[]>(queryKeys.agentSessions(teamId), (rows) =>
        rows?.map((row) => (row.sessionId === sessionId ? { ...row, ...saved } : row)),
      )
      applyChange(client, { teamId, sessionId })
      void client.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
    } catch (error) {
      toast.apiError(t('Could not organize task'), error)
    }
  }

  async function changeChief() {
    try {
      const result = await api.agentSetChiefOfStaff(botId, teamId, !isChief)
      await setListedChiefOfStaff(client, teamId, botId, result.isChiefOfStaff)
      applyChange(client, { teamId, sessionId: botId })
      toast.success(result.isChiefOfStaff ? t('Promoted to Chief of Staff') : t('Demoted to Bot'))
    } catch (error: unknown) {
      toast.apiError(t('Could not change Chief of Staff'), error)
    }
  }

  return (
    <ContextMenu
      x={menu.x}
      y={menu.y}
      onClose={onClose}
      items={[
        ...(canFavorite(menu.item)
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
                  copy(
                    agentSessionUrl(teamId, menu.item.key.slice('agent-session:'.length)),
                    'Link',
                  ),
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
                      onSelect: () =>
                        renameChat(menu.item.botChannelOf ?? sessionId, menu.item.label),
                    },
                    // A Bot's chat wears the Bot's face, so its row changes the Bot's.
                    ...(noun === 'bot'
                      ? [
                          ...(canChangeChief
                            ? [
                                {
                                  key: 'chief-of-staff',
                                  label: isChief
                                    ? t('Demote to Bot')
                                    : t('Promote to Chief of Staff'),
                                  icon: isChief ? ArrowDown : Crown,
                                  onSelect: changeChief,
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
        ...(projectActions && menu.item.projectId
          ? [
              {
                key: 'project-settle',
                label: organization?.settledAt ? t('Reopen task') : t('Settle task'),
                icon: CheckCircle,
                onSelect: () => organize({ settled: !organization?.settledAt }),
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
        ...(!channel &&
        menu.item.key.startsWith('agent-session:') &&
        menu.item.watching !== undefined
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
        ...(noun !== 'chat' &&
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
      ]}
    />
  )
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
const ARCHIVE = {
  task: () => t('Archive Task'),
  bot: () => t('Archive Bot'),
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
