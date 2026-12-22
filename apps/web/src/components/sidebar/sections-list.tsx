import clsx from 'clsx'
import { SIDEBAR_GROUP_GAP_CLASS, SIDEBAR_GROUP_ITEMS_CLASS } from '../SidebarNavItem'
import { BotsDropZone } from './bot-drop'
import { BOTS_SECTION } from './chat-sections'
import { SidebarSectionSkeleton } from './parts'
import { SidebarSectionHeading } from './SidebarSectionHeading'
import type { Item, ItemMenuRequest, Section } from './types'
import type { SidebarFavorite } from '../../lib/sidebarFavorites'
import type { Scope } from '../../types'

import { SectionRows } from './SectionRows'

export type SectionListProps = {
  botPins?: { order: string[]; place: (item: Item, before: Item | null) => void }
  sections: Section[]
  compactRows?: boolean
  scope: Scope
  active: string
  teamView: boolean
  newChatActive: boolean
  archivingIds: ReadonlySet<string>
  isGroupCollapsed: (section: Pick<Section, 'title' | 'defaultCollapsed'>) => boolean
  toggleGroup: (section: Pick<Section, 'title' | 'defaultCollapsed'>) => void
  favoriteMatch: (item: Item) => SidebarFavorite | undefined
  canFavorite: (item: Item) => boolean
  toggleFavorite: (item: Item) => void
  onItemMenu: (menu: ItemMenuRequest) => void
  onSelect: (key: string) => void
  onOpenKey?: (key: string, favoriteLabel: string | null, newTab: boolean) => void
}

export function SidebarSectionList(options: SectionListProps) {
  const { sections, compactRows = false, scope, isGroupCollapsed, toggleGroup } = options

  return (
    <>
      {sections.map((section, idx) => (
        <BotsDropZone
          key={section.title ?? idx}
          // A Task dropped on Bots becomes a Bot.
          enabled={section.title === BOTS_SECTION}
          teamId={scope.teamId}
          className={clsx(
            'transition-[margin-bottom] duration-200',
            section.separator && 'mt-2 border-t border-line-control/60 pt-2',
            compactRows
              ? 'mb-2'
              : section.compact
                ? 'mb-0'
                : isGroupCollapsed(section)
                  ? 'mb-2'
                  : SIDEBAR_GROUP_GAP_CLASS,
          )}
        >
          {(dropSlot) => (
            <>
              {section.title && (
                <div className="flex items-center">
                  <SidebarSectionHeading
                    section={section}
                    collapsed={isGroupCollapsed(section)}
                    toggle={() => toggleGroup(section)}
                  />
                  {section.action}
                </div>
              )}
              {dropSlot}
              <div
                className="t-collapse t-collapse--unpainted"
                data-open={isGroupCollapsed(section) ? 'false' : 'true'}
                // Rows folded away stay mounted, but take no focus and are not read out.
                inert={isGroupCollapsed(section)}
              >
                <div className="t-collapse-inner">
                  <div
                    className={clsx(
                      SIDEBAR_GROUP_ITEMS_CLASS,
                      't-panel-slide [--panel-translate-y:8px]',
                    )}
                    data-open="true"
                  >
                    {section.loading ? (
                      <SidebarSectionSkeleton />
                    ) : (
                      <SectionRows section={section} options={options} />
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </BotsDropZone>
      ))}
    </>
  )
}
