import { useMinuteClock } from '../../hooks/useMinuteClock'
import { useQueryClient } from '@tanstack/react-query'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { organizeProjectTask } from '../../lib/projectRegistry'
import { projectMatchesRuntime } from '../../lib/taskProjects'
import { triage } from './codeTriage'
import { useProactiveSettings } from '../../api/proactive'
import type { Item, ItemMenuRequest } from './types'
import type { AgentConversation } from '../../api/agent-types'
import type { SidebarFavorite } from '../../lib/sidebarFavorites'
import type { Project } from '../../lib/projectRegistry'

export function useSidebarItemMenu({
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
  onChangeChief,
  onCustomSnooze,
}: {
  onCustomSnooze?: (item: Item) => void
  onChangeChief?: (botId?: string) => void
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
  const noun: 'bot' | 'chat' | 'task' = menu.item.bot || menu.item.botChannelOf ? 'bot' : channel ? 'chat' : 'task'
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
  const { data: settings } = useProactiveSettings(noun === 'bot' ? teamId : '')
  const isChief = settings ? settings.chiefBotId === botId : bot?.isChiefOfStaff === true
  const canChangeChief =
    !!onChangeChief &&
    !!settings &&
    !menu.item.readOnlyChat &&
    (isChief || settings.candidates.some((candidate) => candidate.sessionId === botId))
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
  const now = useMinuteClock().getTime()
  const snoozed = Boolean(organization?.snoozedUntil && Date.parse(organization.snoozedUntil) > now)

  async function organize(changes: Parameters<typeof organizeProjectTask>[2]) {
    await triage(teamId, [{ item: menu.item, changes }])
  }

  return {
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
    onChangeChief,
    onCustomSnooze,
    channel,
    noun,
    pinLabel,
    unpinLabel,
    sessionId,
    viewerId,
    client,
    botId,
    isChief,
    canChangeChief,
    projectActions,
    projectTargets,
    organization,
    snoozed,
    organize,
  }
}
