import { windowsRoot } from './project-path'
import { nativeCommand } from './native-command'
import { AppError } from '@/lib/errors'
import { quoteProjectArgument as quote, runProjectCommand } from './host'
import type { ProjectComputer, ProjectScope } from './host'

export type ProjectSnapshot = {
  commit: string
  head: string | null
  indexTree: string | null
  capturedAt: Date
}
const oid = /^[a-f0-9]{40,64}$/

/** Snapshot the working tree using a disposable index. The user's index and refs are never changed. */
export function snapshotCommand(repository: string, reference: string) {
  if (!/^refs\/ngertiin\/checkpoints\/[a-f0-9]{64}\/(start|end|restore)$/.test(reference))
    throw new Error('Invalid checkpoint reference')

  if (windowsRoot(repository)) return nativeCommand('snapshot', { path: repository, reference })
  return `cd -- ${quote(repository)} || exit 1
ref=${quote(reference)}
# Recover an already-written snapshot without recapturing a changed checkout.
if checkpoint=$(git rev-parse --verify "$ref" 2>/dev/null); then
  git show -s --format='%H%n%ct%n%B' "$checkpoint"
  exit $?
fi
[ "$(git config --bool core.sparseCheckout 2>/dev/null)" != true ] || exit 19
head=$(git rev-parse --verify HEAD 2>/dev/null) || head=-
temp=$(mktemp -d "\${TMPDIR:-/tmp}/ngertiin-checkpoint.XXXXXXXX") || exit 1
trap 'rm -rf -- "$temp"' EXIT HUP INT TERM
index=-
original_index=$(git rev-parse --git-path index) || exit 1
if [ -f "$original_index" ]; then
  cp -- "$original_index" "$temp/original-index" || exit 1
  index=$(GIT_INDEX_FILE="$temp/original-index" git write-tree 2>/dev/null) || index=-
fi
export GIT_INDEX_FILE="$temp/worktree-index"
if [ "$index" != - ]; then git read-tree "$index" || exit 1; elif [ "$head" = - ]; then git read-tree --empty || exit 1; else git read-tree "$head" || exit 1; fi
git add -A -- . || exit 1
tree=$(git write-tree) || exit 1
set --
[ "$head" = - ] || set -- -p "$head"
if [ "$index" != - ]; then
  index_commit=$(printf 'Index snapshot\\n' | git -c commit.gpgsign=false -c user.name=Ngertiin -c user.email=checkpoint@ngertiin.invalid commit-tree "$index") || exit 1
  set -- "$@" -p "$index_commit"
fi
checkpoint=$(printf '%s\\n%s\\n' "$head" "$index" | git -c commit.gpgsign=false -c user.name=Ngertiin -c user.email=checkpoint@ngertiin.invalid commit-tree "$tree" "$@") || exit 1
zero=$(printf '%s' "$checkpoint" | tr '0-9a-f' 0)
if ! git update-ref "$ref" "$checkpoint" "$zero"; then
  git show -s --format='%H%n%ct%n%B' "$ref"
  exit $?
fi
git show -s --format='%H%n%ct%n%B' "$checkpoint"`
}

export function parseSnapshot(output: string): ProjectSnapshot {
  const [commit, seconds, head, indexTree, ...tail] = output.trimEnd().split('\n')

  if (
    !commit ||
    !seconds ||
    !head ||
    !indexTree ||
    !oid.test(commit) ||
    !/^\d{1,12}$/.test(seconds ?? '') ||
    (head !== '-' && !oid.test(head ?? '')) ||
    (indexTree !== '-' && !oid.test(indexTree ?? '')) ||
    tail.some(Boolean)
  )
    throw new AppError(
      502,
      'project_checkpoint_invalid',
      'The computer returned an invalid checkpoint.',
    )

  return {
    commit,
    head: head === '-' ? null : head,
    indexTree: indexTree === '-' ? null : indexTree,
    capturedAt: new Date(Number(seconds) * 1000),
  }
}

export async function captureProjectSnapshot(
  scope: ProjectScope,
  computer: ProjectComputer,
  repository: string,
  reference: string,
) {
  const result = await runProjectCommand(scope, computer, snapshotCommand(repository, reference))

  if (result.exitCode !== 0)
    throw new AppError(409, 'project_checkpoint_failed', 'The checkout could not be captured.')

  return parseSnapshot(result.stdout)
}
