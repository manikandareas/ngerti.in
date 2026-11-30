import { readFileSync as ngertiinDeathRead } from 'node:fs'
import { dirname as ngertiinDeathDirname } from 'node:path'

// Why the agent's CLI (Claude Code, Codex) died, in words the person can act on.
// A SIGKILL while this cgroup's OOM kill count went up is the memory limit; any
// other death keeps its own reason. Either way the next message resumes the session.
const NGERTIIN_CGROUP_ROOT = '/sys/fs/cgroup'

function ngertiinDeathText(file) {
  try {
    return ngertiinDeathRead(file, 'utf8')
  } catch {
    return null
  }
}

export function ngertiinOwnCgroup(procCgroup = ngertiinDeathText('/proc/self/cgroup')) {
  const path = procCgroup
    ?.split('\n')
    .find((line) => line.startsWith('0::'))
    ?.slice(3)

  return path ? `${NGERTIIN_CGROUP_ROOT}${path}` : null
}

export function ngertiinOomKills(cgroup) {
  const events = cgroup && ngertiinDeathText(`${cgroup}/memory.events`)

  return Number(/^oom_kill (\d+)$/m.exec(events ?? '')?.[1] ?? 0)
}

/** The tightest memory limit above this cgroup, as "3.5 GB". */
function ngertiinMemoryLimit(cgroup) {
  let limit = Infinity

  for (
    let dir = cgroup;
    dir.startsWith(NGERTIIN_CGROUP_ROOT) && dir !== NGERTIIN_CGROUP_ROOT;
    dir = ngertiinDeathDirname(dir)
  ) {
    const max = Number(ngertiinDeathText(`${dir}/memory.max`)?.trim())

    if (max > 0 && max < limit) limit = max
  }

  return Number.isFinite(limit) ? `${(limit / 1e9).toFixed(1)} GB` : null
}

const ngertiinCgroup = ngertiinOwnCgroup()
const ngertiinOomKillsAtStart = ngertiinOomKills(ngertiinCgroup)

/**
 * Called once, as the adapter gives up on its dead CLI. The message also goes to
 * stderr under a prefix OpenAB reads, so an interruption with no turn in flight
 * (only background work running) still names its cause.
 */
export function ngertiinProcessDeathMessage(agent, reason, cgroup, oomKillsBefore) {
  const message = ngertiinDescribeProcessDeath(agent, reason, cgroup, oomKillsBefore)

  process.stderr.write(`ngertiin-process-death: ${message}\n`)

  return message
}

function ngertiinDescribeProcessDeath(
  agent,
  reason,
  cgroup = ngertiinCgroup,
  oomKillsBefore = ngertiinOomKillsAtStart,
) {
  const signal = /terminated by signal (\w+)/.exec(reason)?.[1]

  if (signal === 'SIGKILL' && cgroup && ngertiinOomKills(cgroup) > oomKillsBefore) {
    const limit = ngertiinMemoryLimit(cgroup)

    return `${agent} ran out of memory: this computer's agents reached their memory limit${limit ? ` (${limit})` : ''} and the system stopped it. Send a message to continue.`
  }

  return `${agent} stopped unexpectedly (${reason}). Send a message to continue.`
}
