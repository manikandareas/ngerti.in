import { layoutProgram } from './layout-command-program'
import { hostCommand } from './native-command'
import { quoteProjectArgument as quote } from './host'
import type { WorkspaceRepository } from './repositories'

// A single host receipt covers the layout. A known failure removes only empty,
// newly created checkout folders; any unknown/dirty effect requires inspection.
// Branch refs are deliberately retained, even after compensation.
export function layoutCommand(path: string, repositories: WorkspaceRepository[]) {
  const input = Buffer.from(JSON.stringify({ path, repositories })).toString('base64')

  return hostCommand(
    path,
    `runner=$(command -v node || command -v bun) || exit 31; exec "$runner" -e ${quote(layoutProgram)} -- ${quote(input)}`,
    'layout',
    { repositories },
  )
}
