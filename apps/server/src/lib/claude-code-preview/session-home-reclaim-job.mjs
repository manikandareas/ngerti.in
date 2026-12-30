// Removes the conversation's CLI homes that apps/runtime/image/session-home.mjs
// creates: <runtime HOME>/.ngertiin/session-homes/<sha256(sessionId)> for the
// owner and <sha256(sessionId)>.<sha256(actor)> for each teammate, unless a
// process still runs with that HOME or inside it (a turn that just started, or
// a shell left running). The next session start recreates a home.
// A fixed program: only the session id travels, as JSON, never into code or a
// shell. Desktop and the CLI bundle this file as every computer's own job.
const fs = await import('node:fs/promises')
const path = await import('node:path')
const os = await import('node:os')
const { createHash, randomUUID } = await import('node:crypto')
// As a panel runner, argv[2] is the run directory holding params.json. As a
// computer's own `session-homes` job, the session id arrives on stdin.
const { text } = await import('node:stream/consumers')
const { sessionId } = JSON.parse(
  process.argv[2]
    ? await fs.readFile(path.join(process.argv[2], 'params.json'), 'utf8')
    : await text(process.stdin),
)
if (typeof sessionId !== 'string' || !sessionId.trim()) process.exit(2)
const id = createHash('sha256').update(sessionId).digest('hex')
const homes = path.join(os.homedir(), '.ngertiin', 'session-homes')
let unreadable
const done = (result) => {
  process.stdout.write(JSON.stringify({ result, unreadable }))
  process.exit(0)
}
// A personal Windows runtime owns all adapters and terminals in a private
// kill-on-close job. Only the supervisor can attest the tree was idle at
// dispatch. Retain legacy homes and any directory with an ambiguous owner.
if (!['linux', 'darwin', 'win32'].includes(process.platform)) done('in_use')
const windowsIdleOwner = Number(process.env.OPENAB_IDLE_HOME_OWNER)
if (
  process.platform === 'win32' &&
  (!windowsIdleOwner || windowsIdleOwner !== process.ppid || process.argv[2])
)
  done('in_use')
const windowsInUse = async (dir) => {
  const meta = await fs.lstat(dir).catch(() => null)
  if (!meta?.isDirectory() || meta.isSymbolicLink()) return true
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => null)
  const leases = entries?.filter((entry) => entry.name.startsWith('.ngertiin-owner-'))
  if (!leases?.length) return true
  for (const lease of leases) {
    const pid = Number(/^\.ngertiin-owner-([1-9]\d{0,9})$/.exec(lease.name)?.[1])
    if (!lease.isFile() || !pid || pid > 0x7fffffff) return true
    if (pid === windowsIdleOwner) continue
    try {
      // A reused PID conservatively delays cleanup. No signal is sent.
      process.kill(pid, 0)
      return true
    } catch (error) {
      if (error.code !== 'ESRCH') return true
    }
  }
  return false
}
// Processes of this user, each marked whether it is inside the runtime's tree:
// in the image, descendants of the topmost ancestor of this job that runs as the
// same user (tini); as a computer's own job, descendants of the gateway that
// launched it, since above it is the person's whole login session. The parent pid in /proc/<pid>/stat is readable for every
// process, so the tree is known even where environ is not. A session process
// can also sit outside it: an orphan adopted by a root pid 1 (Railway).
const userProcesses = async () => {
  const parent = new Map()
  for (const pid of await fs.readdir('/proc')) {
    const stat =
      /^\d+$/.test(pid) && (await fs.readFile('/proc/' + pid + '/stat', 'utf8').catch(() => ''))
    if (stat) parent.set(pid, stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1])
  }
  const sameUser = async (pid) =>
    (await fs.stat('/proc/' + pid).catch(() => null))?.uid === process.getuid()
  let root = String(process.pid)
  if (!process.argv[2]) root = String(process.ppid)
  else
    for (
      let pid = parent.get(root);
      pid && pid !== '0' && (await sameUser(pid));
      pid = parent.get(pid)
    )
      root = pid
  const descends = (pid) => {
    for (let at = pid; at && at !== '0'; at = parent.get(at)) if (at === root) return true
    return false
  }
  // This job and the processes that launched it (instabox exec's sshd-session on a
  // Box, whose environ is unreadable) run no session, so they never keep a home.
  const own = new Set()
  for (let at = String(process.pid); at && at !== '0'; at = parent.get(at)) own.add(at)
  const found = []
  for (const pid of parent.keys()) {
    if (!own.has(pid) && (await sameUser(pid))) found.push([pid, descends(pid)])
  }
  return found
}
// HOME is matched by the original path; a working directory follows the
// directory itself.
// macOS has no /proc: every process's environment from ps and its working directory
// from lsof, as the runtime's idle sweep (apps/runtime/image/session-home.mjs) reads
// them. A job runs with an empty environment, so both are named by path. Nothing
// listed keeps the home.
const darwinInUse = async (dir, byHome) => {
  const { execFile } = await import('node:child_process')
  const run = (command, args) =>
    new Promise((resolve) =>
      execFile(command, args, { maxBuffer: 64 << 20 }, (err, out) =>
        resolve(err && !out ? null : out),
      ),
    )
  const uid = String(process.getuid())
  const env = await run('/bin/ps', ['-E', '-ww', '-o', 'command=', '-U', uid])
  const cwd = await run('/usr/sbin/lsof', ['-a', '-u', uid, '-d', 'cwd', '-Fn'])
  if (env === null || cwd === null) {
    unreadable = 'ps or lsof'
    return true
  }
  const dirs = [dir, await fs.realpath(dir).catch(() => dir)]
  const cwds = cwd
    .split('\n')
    .filter((line) => line.startsWith('n'))
    .map((line) => line.slice(1))
  return (
    env.includes('HOME=' + byHome) ||
    cwds.some((at) => dirs.some((d) => at === d || at.startsWith(d + '/')))
  )
}
const inUse = async (dir, byHome) => {
  if (process.platform === 'win32') return windowsInUse(dir)
  if (process.platform === 'darwin') return darwinInUse(dir, byHome)
  for (const [pid, inTree] of await userProcesses()) {
    try {
      const cwd = await fs.readlink('/proc/' + pid + '/cwd')
      if (cwd === dir || cwd.startsWith(dir + '/')) return true
      const env = await fs.readFile('/proc/' + pid + '/environ', 'utf8')
      if (env.split('\0').includes('HOME=' + byHome)) return true
    } catch (err) {
      // A process can exit before either /proc read, including between cwd and environ.
      if (err.code === 'ENOENT' || err.code === 'ESRCH') continue
      // An unreadable live process in the runtime tree may still use the home.
      if (!inTree) continue
      const comm = await fs.readFile('/proc/' + pid + '/comm', 'utf8').catch(() => '?')
      unreadable = pid + ' ' + comm.trim()
      return true
    }
  }
  return false
}
const names = await fs.readdir(homes).catch(() => [])
// A job killed during the rm, or a failed rename back, leaves a home's
// <home>.reclaim-<ms>-* behind; its next reclaim removes it once nothing uses it.
// One younger than any job may still belong to a running job, so it waits.
const leftover = new RegExp('^(' + id + '(?:\\.[0-9a-f]{64})?)\\.reclaim-([0-9]+)-')
for (const name of names) {
  const match = leftover.exec(name)
  if (!match || !(Date.now() - Number(match[2]) > 10 * 60_000)) continue
  const left = path.join(homes, name)
  if (!(await inUse(left, path.join(homes, match[1]))))
    await fs.rm(left, { recursive: true, force: true }).catch(() => {})
}
const reclaim = async (home) => {
  if (!(await fs.lstat(home).catch(() => null))) return 'absent'
  if (await inUse(home, home)) return 'in_use'
  // Set aside first: a session that starts now gets a fresh home, and one that
  // started during the scan is caught by the second scan and keeps this one.
  const aside = home + '.reclaim-' + Date.now() + '-' + randomUUID()
  // Gone since the check: another backend replica's sweep took it first.
  const moved = await fs.rename(home, aside).then(
    () => true,
    (err) => {
      if (err.code === 'ENOENT') return false
      if (process.platform === 'win32' && ['EPERM', 'EBUSY', 'EACCES'].includes(err.code))
        return null
      throw err
    },
  )
  if (moved === null) return 'in_use'
  if (!moved) return 'absent'
  if (await inUse(aside, home)) {
    await fs.rename(aside, home).catch(() => {})
    return 'in_use'
  }
  await fs.rm(aside, { recursive: true, force: true })
  return 'removed'
}
const teammates = names.filter((name) => new RegExp('^' + id + '\\.[0-9a-f]{64}$').test(name))
const results = []
for (const name of [id, ...teammates]) results.push(await reclaim(path.join(homes, name)))
done(results.includes('in_use') ? 'in_use' : results.includes('removed') ? 'removed' : 'absent')
