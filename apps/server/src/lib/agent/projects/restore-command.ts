import { windowsRoot } from './project-path'
import { nativeCommand } from './native-command'
import { quoteProjectArgument as quote } from './host'
import { snapshotCommand } from './snapshots'
import type { ProjectSnapshot } from './snapshots'

// Git's read-tree can overwrite ignored files even in merge mode. Refuse collisions
// with excluded paths, including file/directory and case-insensitive overlaps.
const collisionCheck = String.raw`
const fs = require('node:fs');
const decode = file => new TextDecoder('utf-8', {fatal:true}).decode(fs.readFileSync(file)).split('\0').filter(Boolean);
const key = path => path.replace(/\/$/, '').normalize('NFC').toLowerCase();
const excluded = decode(process.argv[1]).map(key).sort();
const targets = decode(process.argv[2]);
const paths = new Set(excluded);
for (const entry of targets) {
  const tab = entry.indexOf('\t');
  if (tab < 0 || entry.startsWith('160000 ')) process.exit(26);
  const path = key(entry.slice(tab + 1));
  const parts = path.split('/');
  for (let i=1; i<=parts.length; i++) if (paths.has(parts.slice(0,i).join('/'))) process.exit(25);
  let lo=0, hi=excluded.length;
  const prefix=path+'/';
  while (lo<hi) { const mid=(lo+hi)>>>1; if(excluded[mid]<prefix) lo=mid+1; else hi=mid; }
  if (excluded[lo]?.startsWith(prefix)) process.exit(25);
}
`

/** Restore working files and staging tree, not HEAD, branch, or external effects. */
export function restoreCheckpointCommand(
  path: string,
  expected: ProjectSnapshot,
  target: ProjectSnapshot,
  backupRef: string,
  preflight = false,
) {
  const oid = /^[a-f0-9]{40,64}$/

  for (const value of [
    expected.commit,
    expected.head,
    expected.indexTree,
    target.commit,
    target.indexTree,
  ])
    if (!value || !oid.test(value))
      throw new Error('Restore requires complete checkpoints and a committed HEAD')

  if (windowsRoot(path))
    return nativeCommand('restore', { path, expected, target, backupRef, preflight })
  return `cd -- ${quote(path)} || exit 1
[ "$(pwd -P)" = ${quote(path)} ] || exit 1
[ "$(git rev-parse --show-toplevel)" = ${quote(path)} ] || exit 1
[ "$(git config --bool core.sparseCheckout 2>/dev/null)" != true ] || exit 26
index=$(git rev-parse --git-path index) || exit 1
[ -f "$index" ] || exit 26
# Refuse Git special index flags that a tree-only checkpoint cannot restore.
[ -z "$(git ls-files -v | grep -E '^[a-zS] ')" ] || exit 26
[ -z "$(git ls-files --unmerged)" ] || exit 26
temp=$(mktemp -d "\${TMPDIR:-/tmp}/ngertiin-restore.XXXXXXXX") || exit 1
(umask 077; set -C; : > "$index.lock") 2>/dev/null || { rm -rf -- "$temp"; exit 24; }
lock_inode=$(ls -di "$index.lock" | awk '{print $1}')
trap 'if [ -n "$lock_inode" ] && [ "$(ls -di "$index.lock" 2>/dev/null | cut -d " " -f 1)" = "$lock_inode" ]; then rm -f -- "$index.lock"; fi; rm -rf -- "$temp"' EXIT
trap 'exit 1' HUP INT TERM
# Capture on the host immediately before mutation with the real index locked.
sh -c ${quote(snapshotCommand(path, backupRef))} > "$temp/backup" || exit 1
backup=$(sed -n '1p' "$temp/backup")
[ "$(sed -n '3p' "$temp/backup")" = ${quote(expected.head!)} ] || exit 24
[ "$(sed -n '4p' "$temp/backup")" = ${quote(expected.indexTree!)} ] || exit 24
current=$(git rev-parse "$backup^{tree}") || exit 1
[ "$current" = "$(git rev-parse ${quote(expected.commit + '^{tree}')})" ] || exit 24
[ "$(git rev-parse HEAD)" = ${quote(expected.head!)} ] || exit 24
export GIT_INDEX_FILE="$temp/worktree-index"
git read-tree ${quote(expected.indexTree!)} && git add -A -- . || exit 1
[ "$(git write-tree)" = "$current" ] || exit 24
# Check both trees for gitlinks, and all excluded files against target paths.
git ls-tree -r "$current" > "$temp/current" || exit 1
! grep -q '^160000 ' "$temp/current" || exit 26
git ls-files --others --directory -z > "$temp/excluded" || exit 1
git ls-tree -r -z ${quote(target.commit)} > "$temp/target" || exit 1
runner=$(command -v node || command -v bun) || exit 26
"$runner" -e ${quote(collisionCheck)} -- "$temp/excluded" "$temp/target" || exit $?
GIT_INDEX_FILE="$temp/target-index" git read-tree ${quote(target.indexTree!)} || exit 1
[ -z "$(GIT_INDEX_FILE="$temp/target-index" git ls-files -s | grep '^160000 ')" ] || exit 26
${preflight ? 'exit 0' : ''}
git read-tree -m -u "$current" ${quote(target.commit)} || exit 27
# Publish the target staging tree using the index lock already held.
cat "$temp/target-index" > "$index.lock" && mv -- "$index.lock" "$index" || exit 27
lock_inode=
printf '%s\\n' "$backup"`
}
