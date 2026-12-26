import { Chats } from '../src/features/chat/list'
import { WorkspaceFrame } from '../src/features/shell/workspace'

export default function ChatsPage() {
  return (
    <WorkspaceFrame>
      <Chats />
    </WorkspaceFrame>
  )
}
