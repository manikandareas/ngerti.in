import { retentionProgram as program } from './retention-command-program'
import { hostCommand } from './native-command'
import { quoteProjectArgument as quote } from './host'

export type RetainedRepository = {
  relativePath: string
  sourcePath: string
  path: string
  commonDir: string
  branch: string
  commit: string
}

// Git is the only component allowed to remove a registered checkout. Layout
// directories are removed using rmdir, never recursive removal.
export function retentionCommand(input: {
  root: string
  projectRoot: string
  projectId: string
  workspaceId: string
  mode: 'preview' | 'remove' | 'recreate'
  repos: (Omit<RetainedRepository, 'branch' | 'commit' | 'commonDir'> &
    Partial<Pick<RetainedRepository, 'branch' | 'commit' | 'commonDir'>>)[]
}) {
  const data = Buffer.from(JSON.stringify(input)).toString('base64')

  return hostCommand(
    input.root,
    `runner=$(command -v node || command -v bun) || exit 1; exec "$runner" -e ${quote(program)} -- ${quote(data)}`,
    'retention',
    { input },
  )
}
