// The query may be source code. Keep it in this window, outside the durable layout.
export type WorkspaceSearchState = { draft: string; query: string; scroll: number }

const recent = new Map<string, WorkspaceSearchState>()

export function workspaceSearchState(scope?: string, initial?: string): WorkspaceSearchState {
  if (scope && initial === undefined) {
    const saved = recent.get(scope)

    if (saved) return { ...saved }
  }

  return { query: initial ?? '', draft: initial ?? '', scroll: 0 }
}

export function rememberWorkspaceSearch(scope: string, state: WorkspaceSearchState) {
  recent.delete(scope)
  if (!state.query && !state.draft && !state.scroll) return
  recent.set(scope, state)
  if (recent.size > 48) recent.delete(recent.keys().next().value!)
}

export function forgetWorkspaceSearch(scope: string) {
  const saved = recent.get(scope)

  recent.delete(scope)

  return saved
}
