import { useState } from 'react'

import { t } from '../../i18n'
import { AgentMemoriesView } from '../AgentMemoriesView'
import { ArchivedChatsView } from '../ArchivedChatsView'
import { AuditLogView } from '../AuditLogView'
import { memoryTabs } from '../memories/memoriesShared'
import { TeamMembersView } from '../TeamMembersView'
import { TeamSkillsView } from '../TeamSkillsView'

import { NoTeam, SettingsPageFrame } from './SettingsPageFrame'
import { SettingsTabs } from './shared'

import type { AgentMemoryScope } from '../../api'
import type { JournalChatTarget } from '../../lib/journalEvent'
import type { AtlasTeam } from '../../types'

type OpenAgentChat = (prompt: string, options?: { send?: boolean }) => void

type PageProps = {
  teamId: string | undefined
  currentUserId: string
  onOpenAgentChat?: OpenAgentChat
}

export function SkillsSection({
  teamId,
  currentUserId,
  onOpenAgentChat,
  initialFilter = '',
}: PageProps & { initialFilter?: string }) {
  const [scope, setScope] = useState<'personal' | 'team'>('team')
  const [filter, setFilter] = useState(initialFilter)
  const [count, setCount] = useState(0)

  if (!teamId) return <NoTeam />

  return (
    <SettingsPageFrame
      title={t('Skills')}
      subtitle={t('Reusable know-how your Bots load when a task calls for it.')}
      filter={filter}
      onFilterChange={setFilter}
      count={count}
    >
      <TeamSkillsView
        scope={scope}
        setScope={setScope}
        teamId={teamId}
        currentUserId={currentUserId}
        refreshKey={0}
        filter={filter}
        onCount={setCount}
        onOpenAgentChat={onOpenAgentChat}
      />
    </SettingsPageFrame>
  )
}

export function MemoriesSection({ teamId, onOpenAgentChat }: Omit<PageProps, 'currentUserId'>) {
  const [scope, setScope] = useState<AgentMemoryScope>('personal')
  const [filter, setFilter] = useState('')
  const [count, setCount] = useState(0)

  if (!teamId) return <NoTeam />

  return (
    <SettingsPageFrame
      title={t('Memories')}
      directory
      tabs={<SettingsTabs tabs={memoryTabs} value={scope} onChange={setScope} />}
      searchLabel={t('Search memories')}
      filter={filter}
      onFilterChange={setFilter}
      count={count}
    >
      <AgentMemoriesView
        teamId={teamId}
        scope={scope}
        filter={filter}
        onClearSearch={() => setFilter('')}
        refreshKey={0}
        onCount={setCount}
        onOpenAgentChat={onOpenAgentChat}
      />
    </SettingsPageFrame>
  )
}

export function MembersSection({
  team,
  currentUserId,
}: {
  team?: AtlasTeam
  currentUserId: string
}) {
  const teamId = team?.id
  const [filter, setFilter] = useState('')
  const [count, setCount] = useState(0)

  if (!teamId) return <NoTeam />

  return (
    <SettingsPageFrame
      title={t('Members')}
      directory
      searchLabel={t('Search members')}
      subtitle={t('Invite teammates and review workspace access')}
      filter={filter}
      onFilterChange={setFilter}
      count={count}
    >
      <TeamMembersView
        team={team}
        teamId={teamId}
        currentUserId={currentUserId}
        refreshKey={0}
        filter={filter}
        onCount={setCount}
      />
    </SettingsPageFrame>
  )
}

export function AuditSection({
  onBack,
  teamId,
  onOpenConversation,
}: {
  teamId: string | undefined
  onBack?: () => void
  onOpenConversation?: (sessionId: string, locate?: JournalChatTarget) => void
}) {
  const [filter, setFilter] = useState('')
  const [count, setCount] = useState(0)

  if (!teamId) return <NoTeam />

  return (
    <SettingsPageFrame
      onBack={onBack}
      title={t('Audit log')}
      directory
      searchLabel={t('Search…')}
      subtitle={t('Review activity and resource changes across Bots and tasks')}
      filter={filter}
      onFilterChange={setFilter}
      count={count}
    >
      <AuditLogView
        teamId={teamId}
        refreshKey={0}
        filter={filter}
        onCount={setCount}
        onOpenConversation={onOpenConversation}
      />
    </SettingsPageFrame>
  )
}

export function ArchivedChatsSection({
  teamId,
  onOpenConversation,
}: {
  teamId: string | undefined
  onOpenConversation: (sessionId: string) => void
}) {
  const [filter, setFilter] = useState('')
  const [count, setCount] = useState(0)

  if (!teamId) return <NoTeam />

  return (
    <SettingsPageFrame
      title={t('Archived')}
      directory
      searchLabel={t('Search Bots and tasks')}
      subtitle={t('Your Bots and tasks in this team that you archived or that sat idle for a week')}
      filter={filter}
      onFilterChange={setFilter}
      count={count}
    >
      <ArchivedChatsView
        teamId={teamId}
        filter={filter}
        refreshKey={0}
        onCount={setCount}
        onOpenConversation={onOpenConversation}
      />
    </SettingsPageFrame>
  )
}

export { SettingsPageFrame, NoTeam } from './SettingsPageFrame'
