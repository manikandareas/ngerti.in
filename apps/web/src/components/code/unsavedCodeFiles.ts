import type { WorkspaceFile } from '../../lib/projectWorkspace'

// Keep unsaved text in this window only, never in the restored layout.
type Edit = { text: string; file: WorkspaceFile; pending?: string; busy: boolean }
export const unsavedCodeFiles = new Map<string, Edit>()
function protectEdits(event: BeforeUnloadEvent) {
  if (!unsavedCodeFiles.size) return
  event.preventDefault()
  event.returnValue = true
}
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', protectEdits)
  import.meta.hot?.dispose(() => window.removeEventListener('beforeunload', protectEdits))
}
