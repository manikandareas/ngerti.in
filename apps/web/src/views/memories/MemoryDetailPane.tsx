import { MemoryPanel } from '../../components/secondary-sidebar/MemoryPanel'
import type { AgentMemoryItem, AgentMemoryScope, AgentMemoryScore } from '../../api'

export type MemoryDetailPaneProps = {
  memory: AgentMemoryItem
  score?: AgentMemoryScore
  scope: AgentMemoryScope
  loading: boolean
  // Present only in the Removed view: a VISIBLE restore action — the row
  // context menu alone is unreachable for keyboard and touch users (review).
  onRestore?: () => void
  // Present only in the Active view: same reachability argument as onRestore.
  // Opens the view-level removal dialog (shared with the context menu) so the
  // optional reason capture lives in exactly one place.
  onDelete?: () => void
  onClose: () => void
}

export function MemoryDetailPane(props: MemoryDetailPaneProps) {
  return <MemoryPanel {...props} />
}
