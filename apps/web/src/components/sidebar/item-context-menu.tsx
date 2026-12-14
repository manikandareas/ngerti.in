import { ContextMenu } from '../ContextMenu'

import { useSidebarItemMenu } from './useSidebarItemMenu.ts'
import { conversationCommands } from './conversationCommands.ts'
import { projectCommands, membershipCommands } from './taskCommands.ts'

export function SidebarItemContextMenu(props: Parameters<typeof useSidebarItemMenu>[0]) {
  const itemMenu = useSidebarItemMenu(props)
  const { menu, onClose } = itemMenu

  return (
    <ContextMenu
      x={menu.x}
      y={menu.y}
      onClose={onClose}
      items={[
        ...conversationCommands(itemMenu),
        ...projectCommands(itemMenu),
        ...membershipCommands(itemMenu),
      ]}
    />
  )
}
