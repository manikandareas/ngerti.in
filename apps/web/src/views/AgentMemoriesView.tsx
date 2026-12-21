import { Sparkles } from 'lucide-react'
import { useEffect } from 'react'
import { createPortal } from 'react-dom'

import { ContextMenu } from '../components/ContextMenu'
import { Table } from '../components/Table'
import { AppAlertDialog } from '../components/ui/alert-dialog'
import { Button } from '../components/ui/button'
import { useToolbarSlot } from '../hooks/useToolbarControls'
import { t } from '../i18n'

import { applyFilter } from './cloud/shared'
import { buildMemoryColumns } from './memories/memoryColumns'
import { MemoryDetailPane } from './memories/MemoryDetailPane'
import { useMemoriesList } from './memories/useMemoriesList'
import { useMemoryActions } from './memories/useMemoryActions'
import { useMemoryScorecard } from './memories/useMemoryScorecard'
import { LoadFailed, SettingsCard, SettingsEmptyRow } from './settings/shared'
import { UsageSwitch } from './settings/UsageControls'

import type { AgentMemoryItem, AgentMemoryScope } from '../api'

type Props = {
  teamId: string
  scope: AgentMemoryScope
  onClearSearch: () => void
  filter: string
  refreshKey: number
  onCount?: (n: number) => void
  onLoading?: (loading: boolean) => void
  /** Open a fresh agent chat and auto-send the given prompt. */
  onOpenAgentChat?: (prompt: string, options?: { send?: boolean }) => void
}

export function AgentMemoriesView({
  teamId,
  scope,
  onClearSearch,
  filter,
  refreshKey,
  onCount,
  onLoading,
  onOpenAgentChat,
}: Props) {
  const list = useMemoriesList({ teamId, scope, refreshKey, onLoading })
  const {
    stateFilter,
    setStateFilter,
    state,
    selectedId,
    setSelectedId,
    selectedMemory,
    setSelectedMemory,
    detailLoading,
    setDetailLoading,
    menu,
    setMenu,
    loadingMore,
    loadMore,
    removeFromList,
    confirmDelete,
    setConfirmDelete,
    deleteReason,
    setDeleteReason,
    detailRequestRef,
    reload,
    isActive,
  } = list
  const { openMemory, deleteMemory, restoreMemory, buildMenu, canAct } = useMemoryActions({
    teamId,
    scope,
    stateFilter,
    removeFromList,
    selectedId,
    setSelectedId,
    setSelectedMemory,
    setDetailLoading,
    setConfirmDelete,
    detailRequestRef,
    reload,
  })

  const loaded = state.kind === 'ready' ? state.memories : []
  const hasMore = state.kind === 'ready' && state.hasMore
  // Client-side, like every other list in the app. The API has no search
  // parameter, so this only sees what has been paged in — "Load more" stays
  // available under an active filter so the rest can be pulled in and matched.
  const search = filter.trim()
  const rows = applyFilter(loaded, search, (m) =>
    [m.title, m.text, m.type, ...m.categories].filter(Boolean).join(' '),
  )

  useEffect(() => {
    onCount?.(rows.length)
  }, [rows.length, onCount])

  const { scores } = useMemoryScorecard(teamId, rows)
  const match = rows.find((memory) => memory.id === selectedId)
  const selected = match && (selectedMemory ?? match)
  const controlsSlot = useToolbarSlot('left', isActive)

  if (state.kind === 'error') {
    return (
      <LoadFailed
        message={t('Failed to load memories: {message}', { message: state.message })}
        onRetry={() => void reload()}
      />
    )
  }

  if (state.kind === 'ready' && !state.enabled) {
    return (
      <SettingsCard>
        <SettingsEmptyRow>
          {t('Memory is off. Your Bots can still work without saved memories.')}
        </SettingsEmptyRow>
      </SettingsCard>
    )
  }

  return (
    <div className="@container flex min-h-0 flex-1" data-memory-open={selected ? true : undefined}>
      {menu && canAct(menu.memory) && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={buildMenu(menu.memory)}
          onClose={() => setMenu(null)}
        />
      )}
      {confirmDelete && (
        <AppAlertDialog
          open
          title={t('Remove memory')}
          description={
            <div className="space-y-2.5">
              <p>{t('Remove this memory? You can restore it later from Removed.')}</p>
              <textarea
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                placeholder={t('Why remove it? (optional — e.g. wrong, outdated, duplicate)')}
                rows={2}
                maxLength={300}
                className="w-full resize-none rounded-md bg-surface-sunken border border-line-control px-2.5 py-1.5 text-[12.5px] text-main placeholder:text-quaternary outline-none focus:border-line-control transition-colors"
              />
            </div>
          }
          confirmLabel={t('Remove')}
          destructive
          onConfirm={() => deleteMemory(confirmDelete, deleteReason.trim() || undefined)}
          onClose={() => {
            setConfirmDelete(null)
            setDeleteReason('')
          }}
        />
      )}
      {controlsSlot &&
        createPortal(
          <UsageSwitch
            label={t('Status')}
            value={stateFilter}
            onChange={setStateFilter}
            options={
              [
                { value: 'live', label: t('Active') },
                { value: 'removed', label: t('Removed') },
              ] as const
            }
          />,
          controlsSlot,
        )}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-memory-list="">
        {state.kind === 'ready' && rows.length === 0 ? (
          <SettingsCard>
            <MemoryEmptyRow
              scope={scope}
              removed={stateFilter === 'removed'}
              hasMore={hasMore}
              onClearSearch={search ? onClearSearch : undefined}
              onOpenAgentChat={onOpenAgentChat}
            />
          </SettingsCard>
        ) : (
          <Table<AgentMemoryItem>
            loading={state.kind === 'loading'}
            rows={rows}
            rowKey={(r) => r.id}
            selectedKey={selectedId}
            onPrimaryAction={(r) => void openMemory(r)}
            onRowContextMenu={(r, e) => setMenu({ memory: r, x: e.clientX, y: e.clientY })}
            storageKey={`agent-memories-${scope}`}
            columns={buildMemoryColumns(stateFilter, scores)}
          />
        )}
        {hasMore && (
          <div className="flex shrink-0 justify-center border-t border-line-control/60 py-3">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void loadMore()}
              disabled={loadingMore}
            >
              {loadingMore ? t('Loading…') : t('Load more')}
            </Button>
          </div>
        )}
      </div>
      {selected && (
        <MemoryDetailPane
          memory={selected}
          score={scores[selected.id]}
          scope={scope}
          loading={detailLoading}
          onRestore={
            stateFilter === 'removed' && canAct(selected)
              ? () => void restoreMemory(selected)
              : undefined
          }
          onDelete={
            stateFilter === 'live' && canAct(selected)
              ? () => setConfirmDelete(selected)
              : undefined
          }
          onClose={() => {
            setSelectedId(null)
            setSelectedMemory(null)
          }}
        />
      )}
    </div>
  )
}

function MemoryEmptyRow({
  scope,
  removed,
  hasMore,
  onClearSearch,
  onOpenAgentChat,
}: Pick<Props, 'scope' | 'onOpenAgentChat'> & {
  removed: boolean
  hasMore: boolean
  onClearSearch?: () => void
}) {
  if (onClearSearch) {
    return (
      <SettingsEmptyRow
        action={
          <Button size="sm" variant="ghost" onClick={onClearSearch}>
            {t('Clear search')}
          </Button>
        }
      >
        {hasMore ? t('No matches in the loaded rows.') : t('No memories match your search.')}
      </SettingsEmptyRow>
    )
  }
  if (removed) {
    return (
      <SettingsEmptyRow>
        {t('No removed memories yet. You can restore them here.')}
      </SettingsEmptyRow>
    )
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-4">
      <div className="min-w-0 flex-[1_1_16rem]">
        <h2 className="text-[13px] font-medium text-main">
          {scope === 'personal' ? t('No personal memories yet.') : t('No shared memories yet.')}
        </h2>
        <p className="mt-1 text-[12px] leading-relaxed text-tertiary">
          {scope === 'personal'
            ? t('Tell a Bot what you prefer, like how you want your reports formatted.')
            : t('Facts your Bots remember for everyone in this workspace will appear here.')}
        </p>
      </div>
      {onOpenAgentChat && (
        <Button
          variant="secondary"
          size="sm"
          onClick={() =>
            onOpenAgentChat(
              'I want to teach you something about our team or systems so you remember it — ask me what to remember.',
              { send: true },
            )
          }
        >
          <Sparkles className="size-3.5" />
          {t('Teach Ngertiin something')}
        </Button>
      )}
    </div>
  )
}
