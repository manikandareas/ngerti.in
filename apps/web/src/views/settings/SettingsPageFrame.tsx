import clsx from 'clsx'
import { Plus as PlusIcon, ArrowLeft } from 'lucide-react'
import { useMemo, useState } from 'react'

import { SearchBox } from '../../components/Toolbar'
import { Button } from '../../components/ui/button'
import { UiIcon } from '../../components/ui/ui-icon'
import { ToolbarSlotsContext } from '../../hooks/useToolbarControls'
import { ToolbarPrimaryActionContext } from '../../hooks/useToolbarPrimaryAction'
import { WorkspaceTabContext } from '../../hooks/useWorkspaceTab'
import { t } from '../../i18n'

import type { ToolbarPrimaryAction } from '../../hooks/useToolbarPrimaryAction'
import type { ReactNode } from 'react'

// The page views read whether their tab is in front; inside Settings it always is.
const SETTINGS_TAB = { tabId: 'settings', refreshKey: 0, pollTick: 0, isActive: true }
const noop = () => {}

/**
 * A workspace team page hosted in Settings: the header, and the one controls
 * row the page portals its filters and actions into — the same slots and
 * primary action the workspace toolbar offers it, so the page itself is reused
 * unchanged.
 */
export function SettingsPageFrame({
  title,
  subtitle,
  tabs,
  onBack,
  searchable = true,
  filter,
  onFilterChange,
  count,
  searchLabel,
  searchPlaceholder,
  directory = false,
  inset = true,
  children,
}: {
  title: string
  subtitle?: string
  tabs?: ReactNode
  onBack?: () => void
  /** Hide the search where there is nothing to filter, such as a form. */
  searchable?: boolean
  filter: string
  onFilterChange: (filter: string) => void
  /** Left out where it would count something the page does not show as a list. */
  count?: number
  /** What the search searches, when that is not plain from the page. */
  searchLabel?: string
  searchPlaceholder?: string
  /**
   * Indent the content to the title's edge. Off where the content brings its own
   * gutter: a selectable table's checkbox column already lines its text up.
   */
  inset?: boolean
  directory?: boolean
  /** Lists with their own scroll area can place the header inside it. */
  children: ReactNode | ((header: ReactNode) => ReactNode)
}) {
  const [left, setLeft] = useState<HTMLElement | null>(null)
  const [right, setRight] = useState<HTMLElement | null>(null)
  const [primaryAction, setPrimaryAction] = useState<ToolbarPrimaryAction | null>(null)
  const slots = useMemo(() => ({ left, right, setOccupied: noop }), [left, right])

  const inline = typeof children === 'function'
  const header = (
    <div className={clsx('w-full shrink-0', inline ? 'pt-6 pb-5' : 'px-6 pb-3 pt-10 lg:px-10')}>
      {onBack && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-ml-2.5 mb-2 text-tertiary"
          onClick={onBack}
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.8} />
          {t('Back')}
        </Button>
      )}
      <div className="flex items-start justify-between gap-6">
        <div className="min-w-0">
          <h1 className="truncate text-[24px] font-medium leading-8 tracking-[-0.01em] text-main">
            {title}
            {directory && count !== undefined && count > 0 && (
              <span className="ml-2 align-middle text-[15px] font-normal tabular-nums text-tertiary">
                {count}
              </span>
            )}
          </h1>
          {subtitle && <p className="mt-1 text-[13px] leading-relaxed text-tertiary">{subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2 pt-0.5">
          <div ref={setRight} className="flex items-center gap-2 empty:hidden" />
          {primaryAction && (
            <Button
              size="sm"
              type="button"
              disabled={primaryAction.disabled}
              onClick={primaryAction.onClick}
            >
              <UiIcon size={16} icon={PlusIcon} className="h-4 w-4" />
              {primaryAction.label}
            </Button>
          )}
        </div>
      </div>
      {tabs && <div className="mt-5">{tabs}</div>}
      {/* Shown only while something is in it: a page with no search and no filters has none. */}
      <div
        className={clsx(
          'hidden min-h-8 items-center gap-2 has-[>:not(:empty)]:flex',
          inline || tabs ? 'mt-4' : 'mt-6',
          tabs && 'flex-wrap',
        )}
      >
        {searchable && (
          <div
            className={
              directory
                ? clsx(
                    'min-w-0 flex-1 rounded-lg border border-line-control bg-surface p-1',
                    tabs && 'basis-44',
                  )
                : 'contents'
            }
          >
            <SearchBox
              fill={directory}
              filter={filter}
              onFilterChange={onFilterChange}
              count={count}
              label={searchLabel}
              placeholder={searchPlaceholder}
            />
          </div>
        )}
        <div ref={setLeft} className="flex min-w-0 items-center gap-1 empty:hidden" />
      </div>
    </div>
  )

  return (
    <div
      className={clsx(
        'flex h-full min-h-0 flex-1 flex-col',
        directory &&
          'mx-auto w-full max-w-[960px] min-w-0 has-[[data-journal-open]]:max-w-[1380px]',
        directory && 'has-[[data-memory-open]]:max-w-[1380px]',
      )}
    >
      {!inline && header}
      <WorkspaceTabContext.Provider value={SETTINGS_TAB}>
        <ToolbarPrimaryActionContext.Provider value={setPrimaryAction}>
          <ToolbarSlotsContext.Provider value={slots}>
            <div
              className={clsx(
                'flex min-h-0 flex-1 flex-col',
                directory ? 'px-6 lg:px-10' : inset && 'px-4 lg:px-8',
              )}
            >
              {inline ? children(header) : children}
            </div>
          </ToolbarSlotsContext.Provider>
        </ToolbarPrimaryActionContext.Provider>
      </WorkspaceTabContext.Provider>
    </div>
  )
}

export function NoTeam() {
  return (
    <div className="max-w-[640px] mx-auto py-10 px-8 text-[13px] text-tertiary">
      {t('No workspace selected.')}
    </div>
  )
}
