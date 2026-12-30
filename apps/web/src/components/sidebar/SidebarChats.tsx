import { t } from '../../i18n'

import { SidebarSectionList } from './sections-list'
import { SidebarBotPins } from './SidebarBotPins'

import type { SectionListProps } from './sections-list'
import type { Item } from './types'

/** Keyboard navigation and the pin shelf follow the same ordered list of conversations. */
export function SidebarChats({ sections, ...props }: SectionListProps) {
  const [chats, ...favorites] = sections
  const pinned = (item: Item) => Boolean(props.favoriteMatch(item))
  const list = chats.items.filter((item) => !pinned(item))

  return (
    <nav aria-label={t('Chat')} className="flex flex-auto flex-col px-2">
      <SidebarBotPins
        bots={chats.items}
        order={props.botPins?.order}
        onPlace={props.botPins?.place}
        pinned={pinned}
        toggle={props.toggleFavorite}
        onItemMenu={props.onItemMenu}
        onSelect={props.onSelect}
        onOpenKey={props.onOpenKey}
        teamId={props.scope.teamId}
      >
        {!chats.loading && !chats.items.length && (
          <p className="px-3 py-6 text-center text-xs text-tertiary">{t('No Bots yet')}</p>
        )}
        <SidebarSectionList {...props} sections={[{ ...chats, items: list }, ...favorites]} />
      </SidebarBotPins>
    </nav>
  )
}
