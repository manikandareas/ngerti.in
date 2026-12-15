import { Archive, Bot, Columns3, House, Inbox, ScrollText, Users } from 'lucide-react'
import { Suspense } from 'react'

import { t } from '../../i18n'
import { ArchivedChatsView } from '../../views/ArchivedChatsView'
import { ArtifactView } from '../../views/ArtifactView'
import { AuditLogView } from '../../views/AuditLogView'
import { LazyBoardView } from '../../views/board/LazyBoardView'
import { BrowserView } from '../../views/BrowserView'
import { HomeView } from '../../views/home/HomeView'
import { InboxView } from '../../views/InboxView'
import { RuntimeFilesView } from '../../views/RuntimeFilesView'
import { AgentSection } from '../../views/settings/AgentSection'
import { TeamMembersView } from '../../views/TeamMembersView'

import { DesktopView, RuntimeTerminalView } from './LazyRuntimeViews'

import type { ScopeRenderContext } from './context'

// Browser owns its dynamic page metadata; other pages use the shared wrapper.
// eslint-disable-next-line sonarjs/function-return-type
export function renderTeamToolPages(ctx: ScopeRenderContext): React.ReactNode | undefined {
  const {
    scope,
    active,
    currentUserId,
    filter,
    onFilterChange,
    refreshKey,
    onCount,
    onLoading,
    isTeamAdmin,
    onOpenAuditConversation,
    onOpenConversation,
    onOpenNgertiinLink,
    renderPage,
  } = ctx

  if (scope.kind !== 'team') return undefined

  if (active === 'team.agents') {
    return renderPage(
      'team.agents',
      t('Computers'),
      <Bot className="w-3.5 h-3.5 text-tertiary" strokeWidth={1.8} />,
      <AgentSection
        key={scope.teamId}
        teamId={scope.teamId}
        isAdmin={isTeamAdmin}
        filter={filter}
        refreshKey={refreshKey}
        onCount={onCount}
        onLoading={onLoading}
      />,
    )
  }

  if (active === 'team.files') {
    return (
      <RuntimeFilesView
        key={JSON.stringify([scope.teamId, filter])}
        teamId={scope.teamId}
        filePath={filter}
        onOpenConversation={onOpenConversation}
        onReference={(path) => ctx.openInChat(' ' + JSON.stringify(path) + ' ', { mode: 'text' })}
      />
    )
  }

  if (active === 'team.artifact') {
    return (
      <ArtifactView
        key={filter}
        teamId={scope.teamId}
        artifactId={filter}
        onAskAgent={(prompt) => ctx.openInChat(prompt, { mode: 'text' })}
      />
    )
  }

  if (active === 'team.terminal')
    return (
      <Suspense fallback={<div className="m-auto text-sm text-tertiary">{t('Loading…')}</div>}>
        <RuntimeTerminalView key={filter} teamId={scope.teamId} sessionId={filter || undefined} />
      </Suspense>
    )

  if (active === 'team.desktop')
    return (
      <Suspense fallback={<div className="m-auto text-sm text-tertiary">{t('Loading…')}</div>}>
        <DesktopView teamId={scope.teamId} filter={filter} onFilterChange={onFilterChange} />
      </Suspense>
    )

  if (active === 'team.browser') {
    return (
      <BrowserView
        teamId={scope.teamId}
        url={ctx.browserUrl}
        onNavigate={ctx.onBrowserNavigate}
        onComment={(text, filePaths) => ctx.openInChat(text, { mode: 'text', filePaths })}
      />
    )
  }

  if (active === 'team.members') {
    return renderPage(
      'team.members',
      t('Members'),
      <Users className="w-3.5 h-3.5 text-tertiary" strokeWidth={1.8} />,
      <TeamMembersView
        teamId={scope.teamId}
        currentUserId={currentUserId}
        filter={filter}
        refreshKey={refreshKey}
        onCount={onCount}
        onLoading={onLoading}
      />,
    )
  }
  if (active === 'team.archived-chats') {
    return renderPage(
      'team.archived-chats',
      t('Archived'),
      <Archive className="w-3.5 h-3.5 text-tertiary" strokeWidth={1.8} />,
      <ArchivedChatsView
        teamId={scope.teamId}
        filter={filter}
        refreshKey={refreshKey}
        onCount={onCount}
        onLoading={onLoading}
        onOpenConversation={onOpenConversation}
      />,
    )
  }
  if (active === 'team.home') {
    return renderPage(
      'team.home',
      t('Home'),
      <House className="w-3.5 h-3.5 text-tertiary" strokeWidth={1.8} />,
      <HomeView
        teamId={scope.teamId}
        onOpenConversation={onOpenConversation}
        onOpenLink={onOpenNgertiinLink}
      />,
    )
  }
  if (active === 'team.inbox') {
    return renderPage(
      'team.inbox',
      t('Inbox'),
      <Inbox className="w-3.5 h-3.5 text-tertiary" strokeWidth={1.8} />,
      <InboxView
        teamId={scope.teamId}
        query={filter}
        refreshKey={refreshKey}
        onCount={onCount}
        onLoading={onLoading}
        onOpenConversation={onOpenConversation}
        onOpenLink={onOpenNgertiinLink}
      />,
    )
  }
  if (active === 'team.board') {
    return renderPage(
      'team.board',
      t('Board'),
      <Columns3 className="size-3.5 text-tertiary" strokeWidth={1.8} />,
      <Suspense
        fallback={
          <div className="flex flex-1 items-center justify-center text-sm text-tertiary">
            {t('Loading boards…')}
          </div>
        }
      >
        <LazyBoardView
          key={`${scope.teamId}:${currentUserId}`}
          teamId={scope.teamId}
          currentUserId={currentUserId}
          filter={filter}
          refreshKey={refreshKey}
          onLoading={onLoading}
          onFilterChange={onFilterChange}
          onOpenConversation={onOpenConversation}
        />
      </Suspense>,
    )
  }
  if (active === 'team.audit') {
    return renderPage(
      'team.audit',
      t('Audit log'),
      <ScrollText className="w-3.5 h-3.5 text-tertiary" strokeWidth={1.8} />,
      <AuditLogView
        teamId={scope.teamId}
        refreshKey={refreshKey}
        filter={filter}
        onCount={onCount}
        onLoading={onLoading}
        onOpenConversation={onOpenAuditConversation}
      />,
    )
  }

  return undefined
}
