import clsx from 'clsx'
import { ChevronDown, ChevronRight } from 'lucide-react'

import { t } from '../../i18n'
import { favoriteSessionId } from '../../lib/sidebarPinnedChats'
import { SIDEBAR_ITEM_SHORTCUTS } from '../../lib/teamOverviewNav'
import { SidebarNavIcon, SidebarNavItem } from '../SidebarNavItem'
import { PX_PIN } from '../ui/chatGlyphs'
import { Kbd } from '../ui/kbd'
import { PixelIcon } from '../ui/PixelIcon'

import { BotPinFace } from './BotPinFace'
import { chatTime } from './chat-preview'
import { BOTS_SECTION, sectionFolds } from './chat-sections'
import { FavoriteToggle } from './favorite-toggle'
import { FoldedStatus } from './folded-status'
import { NestedRowBody } from './nest-guides'
import { RowDetail } from './row-detail'
import { SessionRowSurface } from './SessionRowSurface'
import { isSidebarItemActive } from './types'

import type { SectionListProps } from './sections-list'
import type { Item, Section } from './types'

function foldLabel(item: Item, folded: boolean): string {
  if (item.project) return folded ? t('Expand') : t('Collapse')

  return folded ? t('Show sub-tasks') : t('Hide sub-tasks')
}

export function SectionRows({ section, options }: { section: Section; options: SectionListProps }) {
  const {
    compactRows = false,
    scope,
    active,
    teamView,
    newChatActive,
    archivingIds,
    isGroupCollapsed,
    toggleGroup,
    favoriteMatch,
    canFavorite,
    toggleFavorite,
    onItemMenu,
    onSelect,
    onOpenKey,
  } = options
  const folds = sectionFolds(section, isGroupCollapsed, toggleGroup)

  return (
    <>
      {folds.nest().map(({ item, trail, hasChildren, hidden }) => {
        const Icon = item.icon
        const face =
          item.channel && Icon ? (
            <BotPinFace item={item} size={36} />
          ) : (
            (item.iconNode ?? (Icon && <SidebarNavIcon icon={Icon} />))
          )
        const isActive =
          item.enabled &&
          (item.key === 'team.agent'
            ? newChatActive
            : item.active ||
              isSidebarItemActive(scope, active, item.key) ||
              // A folded parent stands in for the open thread it hides.
              hidden.some((row) => row.active))
        const rowSessionId = item.key.startsWith('agent-session:')
          ? item.key.slice('agent-session:'.length)
          : null
        // Same gate as the context menu: team-level, enabled rows only.
        const shortcut = SIDEBAR_ITEM_SHORTCUTS[item.key]
        const favorited = Boolean(favoriteMatch(item))
        const leading =
          favorited && face && (item.bot || item.channel) ? (
            <span className="relative inline-flex shrink-0">
              {face}
              <PixelIcon
                rows={PX_PIN}
                size={2}
                className="absolute -bottom-0.5 -left-1 rotate-[30deg] text-[#ff6b6b] [filter:drop-shadow(1px_1px_0_rgba(0,0,0,0.45))]"
              />
            </span>
          ) : (
            face
          )
        const chatRow = favoriteSessionId({ key: item.key, href: item.href }) !== null
        // Bots read as a chat list (name over latest message), also in the compact
        // flat list; Tasks and Projects stay one line.
        const twoLine = chatRow && !item.task && (!compactRows || section.title === BOTS_SECTION)
        const compact = compactRows && !twoLine
        const bot = (chatRow && !item.task) || Boolean(item.botNested)
        const favoriteToggle = canFavorite(item) ? (
          <FavoriteToggle
            pin={item.bot || item.botChannelOf ? 'bot' : item.channel ? 'chat' : undefined}
            favorited={favorited}
            label={item.label}
            onToggle={() => toggleFavorite(item)}
          />
        ) : null
        // A thread parent folds its threads; the fold is remembered
        // per team like a section's.
        const folded = hasChildren && folds.folded(item.key)
        const foldToggle = hasChildren ? (
          <span
            role="button"
            aria-label={foldLabel(item, folded)}
            title={foldLabel(item, folded)}
            onClick={(e) => {
              e.stopPropagation()
              folds.toggleFold(item.key)
            }}
            className={clsx(
              'flex-shrink-0 inline-flex items-center justify-center w-5 h-5 rounded text-tertiary hover:text-main hover:bg-[var(--sidebar-overlay-hover)]',
              // Always in flow so the row never reflows; shown at rest only when folded.
              !folded && 'invisible group-hover:visible',
            )}
          >
            {folded ? (
              <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.8} />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.8} />
            )}
          </span>
        ) : null
        const row = (
          <SessionRowSurface
            item={item}
            active={isActive}
            onOpenKey={onOpenKey}
            onSelect={onSelect}
            sessionId={rowSessionId}
            teamId={scope.teamId}
            revealDetail={Boolean(item.description)}
            onContextMenu={
              // Only open when the menu would have something in it.
              canFavorite(item) || (teamView && Boolean(rowSessionId))
                ? (e) => {
                    e.preventDefault()
                    onItemMenu({ x: e.clientX, y: e.clientY, item })
                  }
                : undefined
            }
          >
            <SidebarNavItem
              active={isActive}
              twoLine={twoLine}
              compact={compact}
              sharedBackground={Boolean(item.description)}
              disabled={!item.enabled}
              navigateOnRelease={Boolean(rowSessionId)}
              onClick={(event) => {
                if (!item.enabled) return
                item.onPress?.()
                // cmd/ctrl-click opens beside the current page, as it does
                // everywhere else; a plain click still navigates in place.
                const newTab = event.metaKey || event.ctrlKey

                if (item.onActivate) item.onActivate(newTab)
                else if (newTab && onOpenKey) onOpenKey(item.key, null, true)
                else onSelect(item.key)
              }}
              label={item.label}
              preview={twoLine ? (item.previewNode ?? item.preview) : undefined}
              time={twoLine ? item.time : undefined}
              animateLabel={chatRow}
              note={item.note}
              badge={item.badge}
              badgeClassName={item.key === 'team.inbox' ? 'inbox-badge' : undefined}
              trailing={
                <>
                  {item.trailing}
                  {compact && item.lastActiveAt && (
                    <span className="text-[11px] font-normal tabular-nums text-tertiary">
                      {item.time ?? chatTime(item.lastActiveAt)}
                    </span>
                  )}
                  <FoldedStatus rows={hidden} />
                </>
              }
              edge={foldToggle}
              hoverActions={
                shortcut || favoriteToggle || item.actions ? (
                  <>
                    {shortcut && <Kbd combo={shortcut} className="pointer-events-none" />}
                    {favoriteToggle}
                    {item.actions}
                  </>
                ) : undefined
              }
              icon={
                compact && leading && (item.bot || item.channel) ? (
                  <span className="flex size-5 shrink-0 items-center justify-center">
                    <span className="flex shrink-0 scale-[.58] items-center">{leading}</span>
                  </span>
                ) : (
                  (leading ?? null)
                )
              }
              revealDetail={Boolean(item.description)}
            />
            <RowDetail item={item} />
          </SessionRowSurface>
        )

        // Chat rows collapse out (t-collapse, grid-rows) while an
        // archive is in flight; other rows render flat.
        // Keyed by item.key, not index: the list shrinks when an
        // archive lands, and positional keys would hand the removed
        // row's data-open state to its neighbor, replaying a bogus
        // collapse.
        return rowSessionId ? (
          <div
            key={item.key}
            data-task-reflow-key={item.task && !item.bot ? item.key : undefined}
            className={clsx(
              't-collapse t-sidebar-session t-stagger relative transition-opacity duration-150',
              item.task && !item.bot && !item.botNested && 't-task-row',
              item.taskDivider && 'mt-2 border-t border-line-control/60 pt-2',
              archivingIds.has(rowSessionId) ? 'is-hiding' : 'is-shown',
            )}
            title={
              item.task && !item.bot && item.taskState === 'working' ? t('Working') : undefined
            }
            data-open={archivingIds.has(rowSessionId) ? 'false' : 'true'}
          >
            <NestedRowBody trail={trail} expanded={hasChildren && !folded} bot={bot}>
              {row}
            </NestedRowBody>
          </div>
        ) : (
          <div
            key={item.key}
            data-task-reflow-key={item.project ? item.key : undefined}
            className={item.taskDivider ? 'mt-2 border-t border-line-control/60 pt-2' : undefined}
          >
            {row}
          </div>
        )
      })}
    </>
  )
}
