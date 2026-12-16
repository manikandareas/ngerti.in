/** A `git status -b` header such as `main...origin/main [ahead 6, behind 2]`. */
export function parseGitBranch(header: string) {
  const bracket = header.indexOf(' [')
  const head = bracket < 0 ? header : header.slice(0, bracket)
  const track = bracket < 0 ? '' : header.slice(bracket)
  const [name = head, upstream] = head.split('...')

  return {
    name: name || head,
    upstream,
    ahead: Number(/ahead (\d+)/.exec(track)?.[1] ?? 0),
    behind: Number(/behind (\d+)/.exec(track)?.[1] ?? 0),
  }
}

/** `main...origin/main [ahead 6, behind 2]` → `main ↑6 ↓2`. */
export function gitBranchLabel(header: string): string {
  const { name, ahead, behind } = parseGitBranch(header)

  return [name, ahead && `↑${ahead}`, behind && `↓${behind}`].filter(Boolean).join(' ')
}

/** The remote a push goes to: the upstream's, else `origin`, else the first. `publish` when there is no upstream yet. */
export function gitPushTarget(header: string, remotes: readonly string[]) {
  const { upstream } = parseGitBranch(header)
  const tracked = upstream && remotes.find((remote) => upstream.startsWith(remote + '/'))
  const remote = tracked || (remotes.includes('origin') ? 'origin' : remotes[0])

  return remote ? { remote, action: tracked ? ('push' as const) : ('publish' as const) } : null
}
