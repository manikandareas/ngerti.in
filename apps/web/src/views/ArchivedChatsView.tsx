import clsx from 'clsx'
import { Archive, ArchiveRestore, ChevronDown, ListChecks, Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'

import { useSentinelAutoLoad } from '../components/agent/panel/historyPageHooks'
import { HistoryConversationRow } from '../components/agent/panel/historyRows'
import { EmptyState } from '../components/EmptyState'
import { AgentAvatar } from '../components/agent/AgentAvatar'
import { ChatIcon } from '../components/channels/channelParts'
import { onBotsPage } from '../components/sidebar/chat-item'
import { Button } from '../components/ui/button'
import { t } from '../i18n'

import { archivedAtLabel } from './archived-chats/archivedChatsList'
import { useArchivedChats } from './archived-chats/useArchivedChats'
import { LoadFailed } from './settings/shared'

type Props = {
  teamId: string
  filter: string
  refreshKey: number
  onCount?: (n: number) => void
  onLoading?: (loading: boolean) => void
  onOpenConversation: (sessionId: string) => void
}

export function ArchivedChatsView({
  teamId,
  filter,
  refreshKey,
  onCount,
  onLoading,
  onOpenConversation,
}: Props) {
  const {
    items,
    loading,
    failed,
    retry,
    loadingMore,
    hasMore,
    search,
    restoringIds,
    loadMore,
    unarchive,
  } = useArchivedChats({ teamId, filter, refreshKey, onLoading })
  const { scrollRef, sentinelRef } = useSentinelAutoLoad(hasMore, loadMore)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const groups = [
    ['bots', t('Bots'), items.filter(onBotsPage)],
    ['tasks', t('Tasks'), items.filter((conversation) => !onBotsPage(conversation))],
  ] as const

  useEffect(() => {
    onCount?.(items.length)
  }, [items.length, onCount])

  if (!loading && failed && items.length === 0)
    return (
      <div className="mx-auto w-full max-w-[820px] px-9 pt-6">
        <LoadFailed message={t('Couldn’t load archived Bots and tasks.')} onRetry={retry} />
      </div>
    )
  if (!loading && items.length === 0 && !search) {
    return (
      <EmptyState
        icon={Archive}
        title={t('No archived Bots or tasks')}
        description={t(
          'Bots and tasks you archive, and those left idle for a week, are kept here. Unarchive one to put it back.',
        )}
      />
    )
  }

  return (
    <div className="flex-1 min-h-0 overflow-hidden selectable">
      <div
        ref={scrollRef}
        className="h-full min-h-0 overflow-y-auto overflow-x-hidden scrollbar-thin pb-8"
      >
        <div
          className={clsx(
            'mx-auto w-full max-w-[880px] space-y-5 pt-1 transition-opacity',
            loading && items.length > 0 && 'opacity-50 pointer-events-none',
          )}
        >
          {items.length === 0 && (
            <div className="px-3 py-4 text-[12.5px] text-tertiary">
              {loading ? t('Loading…') : t('No archived Bots or tasks match your search.')}
            </div>
          )}
          {groups.map(([key, label, group]) =>
            group.length > 0 ? (
              <section key={key} className="@container">
                <button
                  type="button"
                  aria-expanded={!collapsed[key]}
                  onClick={() => setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }))}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-[13px] font-medium text-main hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
                >
                  <ChevronDown
                    size={15}
                    className={clsx(
                      'text-tertiary transition-transform',
                      collapsed[key] && '-rotate-90',
                    )}
                  />
                  {label}
                  <span className="font-normal tabular-nums text-tertiary">{group.length}</span>
                </button>
                {!collapsed[key] && (
                  <div className="mt-1 divide-y divide-line-control/60 overflow-hidden rounded-xl border border-line-control">
                    {group.map((conversation) => (
                      <HistoryConversationRow
                        key={conversation.sessionId}
                        conversation={conversation}
                        opening={false}
                        leading={
                          conversation.kind === 'channel' ? (
                            <ChatIcon
                              faces={conversation.faces}
                              title={conversation.title}
                              size={34}
                            />
                          ) : key === 'bots' ? (
                            <AgentAvatar
                              agentId={conversation.sessionId}
                              avatar={conversation.avatar}
                              avatarBackground={conversation.avatarBackground}
                              size={34}
                              showBadge={false}
                            />
                          ) : (
                            <span className="flex size-[34px] items-center justify-center rounded-lg bg-surface-sunken text-secondary">
                              <ListChecks size={18} strokeWidth={1.7} />
                            </span>
                          )
                        }
                        detail={
                          <span className="@[540px]:hidden">
                            {archivedAtLabel(conversation.archivedAt)} ·{' '}
                          </span>
                        }
                        titleClassName="text-[14px] font-medium text-main"
                        timeClassName="mt-1"
                        avatarSize={34}
                        onOpenConversation={onOpenConversation}
                        trailing={
                          <div className="mr-2 flex shrink-0 items-center gap-2 @[640px]:gap-5">
                            <span className="hidden text-[12px] tabular-nums text-tertiary @[540px]:inline">
                              {archivedAtLabel(conversation.archivedAt)}
                            </span>
                            <Button
                              variant="ghost"
                              aria-label={
                                conversation.kind === 'channel'
                                  ? t('Unarchive')
                                  : conversation.avatar
                                    ? t('Unarchive Bot')
                                    : t('Unarchive Task')
                              }
                              size="sm"
                              disabled={restoringIds.has(conversation.sessionId)}
                              onClick={() => void unarchive(conversation)}
                            >
                              {restoringIds.has(conversation.sessionId) ? (
                                <Loader2 size={16} className="animate-spin" />
                              ) : (
                                <ArchiveRestore size={16} strokeWidth={1.8} />
                              )}
                              <span className="hidden @[440px]:inline">{t('Unarchive')}</span>
                            </Button>
                          </div>
                        }
                      />
                    ))}
                  </div>
                )}
              </section>
            ) : null,
          )}
          {hasMore && (
            <div ref={sentinelRef} className="flex items-center justify-center py-3">
              {loadingMore && <Loader2 className="h-4 w-4 animate-spin text-primary" />}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
