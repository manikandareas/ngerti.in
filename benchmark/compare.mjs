import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const dir = fileURLToPath(new URL('.', import.meta.url))
const [before = 'before', after = 'after', scrollBefore, scrollAfter] = process.argv.slice(2)
const read = async (label) =>
  JSON.parse(await readFile(resolve(dir, 'results', label + '.json'), 'utf8'))
const base = await read(before)
const next = await read(after)
assert.deepEqual(
  base.parameters,
  next.parameters,
  'Workload parameters changed; do not compare these runs',
)
const percentile = (samples, p = 0.95) =>
  samples.slice().sort((a, b) => a - b)[Math.ceil(samples.length * p) - 1]
const fmt = (n) => (typeof n === 'number' ? n.toFixed(1) : '—')
const mib = (n) => (typeof n === 'number' ? n / 1048576 : undefined)
const delta = (a, b) =>
  typeof a === 'number' && typeof b === 'number' && a !== 0
    ? ((100 * (b - a)) / a).toFixed(1) + '%'
    : '—'
const metric = (name, a, b) => `| ${name} | ${fmt(a)} | ${fmt(b)} | ${delta(a, b)} |`
const section = (name, a, b) =>
  [
    '## ' + name,
    '| Metric | Before | After | Change |',
    '|---|---:|---:|---:|',
    metric('Cold switch p95 (ms)', a.cold.p95, b.cold.p95),
    metric('Warm switch p95 (ms)', a.warm.p95, b.warm.p95),
    metric('Task mount (ms)', a.taskOpenMs, b.taskOpenMs),
    metric('Bot traversal frame p95 (ms)', a.botScroll.p95, b.botScroll.p95),
    metric('Task traversal frame p95 (ms)', a.taskScroll.p95, b.taskScroll.p95),
    metric('Task frames >33.4ms', a.taskScroll.over33ms, b.taskScroll.over33ms),
    metric('Task content update p95 (ms)', a.streamUpdate.p95, b.streamUpdate.p95),
    metric(
      'Bot query entries after 12 threads',
      a.snapshots.afterDistinct.queries,
      b.snapshots.afterDistinct.queries,
    ),
    metric('Bot mounted posts', a.snapshots.afterDistinct.posts, b.snapshots.afterDistinct.posts),
    metric('Task mounted messages', a.snapshots.taskLoaded.posts, b.snapshots.taskLoaded.posts),
    metric('Task DOM elements', a.snapshots.taskLoaded.nodes, b.snapshots.taskLoaded.nodes),
    metric(
      'Task live JS heap after GC (MiB)',
      mib(a.snapshots.taskLoaded.heapUsedBytes),
      mib(b.snapshots.taskLoaded.heapUsedBytes),
    ),
    metric(
      'Live JS heap after leaving Task (MiB)',
      mib(a.snapshots.afterTask.heapUsedBytes),
      mib(b.snapshots.afterTask.heapUsedBytes),
    ),
    '',
    `Warm target (${next.parameters.warmCacheTargetMs}ms): ${b.warm.p95 <= next.parameters.warmCacheTargetMs ? 'met' : 'not met'}. Logical anchor: ${b.anchor.savedView?.id && b.anchor.savedView.id === b.anchor.restoredView?.id && Math.abs(b.anchor.savedView.offset - b.anchor.restoredView.offset) <= 2 ? 'restored' : 'not established'}.`,
    b.soak?.length
      ? 'Soak live heap MiB (after GC where supported): ' +
        b.soak.map((s) => fmt(mib(s.heapUsedBytes))).join(', ') +
        '; cache entries: ' +
        b.soak.map((s) => s.queries).join(', ')
      : '',
    '',
  ].join('\n')
let output =
  '# Thread performance benchmark\n\n' +
  `Compared \`${before}\` against \`${after}\`. Lower is better for timing, DOM count and heap; RSS is a separate OS metric.\n\n`
for (const [name, a] of Object.entries(base.engines)) {
  const b = next.engines[name]
  if (!b) continue
  if (a.version !== b.version) output += `**Warning:** ${name} versions differ.\n\n`
  output += section(name, a, b) + '\n'
}
try {
  const a = await read(before + '-tauri'),
    b = await read(after + '-tauri')
  assert.deepEqual(a.parameters, b.parameters)
  const adapt = (n) => {
    const d = n.data
    return {
      ...d,
      cold: { p95: percentile(d.cold) },
      warm: { p95: percentile(d.warm) },
      botScroll: { p95: percentile(d.botScroll.frames) },
      taskScroll: {
        p95: percentile(d.taskScroll.frames),
        over33ms: d.taskScroll.frames.filter((x) => x > 33.4).length,
      },
      streamUpdate: { p95: percentile(d.streamTimes) },
    }
  }
  output += section('Tauri (actual WKWebView; fixture renderer)', adapt(a), adapt(b))
  output += '\n### Native RSS samples (MiB)\n\n'
  const rss = (n) =>
    n.processSamples
      .map((s) =>
        s.newWebContentProcesses.length === 1
          ? fmt(s.newWebContentProcesses[0].rssKiB / 1024)
          : 'ambiguous',
      )
      .join(', ')
  output +=
    'WebContent candidate before: ' + rss(a) + '\n\nWebContent candidate after: ' + rss(b) + '\n\n'
  output +=
    'Rust host before: ' +
    a.processSamples.map((s) => fmt(s.hostRssKiB / 1024)).join(', ') +
    '\n\nRust host after: ' +
    b.processSamples.map((s) => fmt(s.hostRssKiB / 1024)).join(', ') +
    '\n\n'
  output +=
    'RSS is a series of resident-memory samples, not an allocation profile, physical footprint or proof of a leak. No provider runtime processes were launched.\n'
} catch (e) {
  if (e.code !== 'ENOENT') throw e
}
if (scrollBefore && scrollAfter) {
  const a = await read(scrollBefore),
    b = await read(scrollAfter)
  assert.deepEqual(a.parameters, b.parameters)
  assert.deepEqual(a.scrollParameters, b.scrollParameters)
  output += '\n## Continuous scroll (supplemental)\n\n'
  output += `Fixed ${a.scrollParameters.stepPx}px per frame, ${a.scrollParameters.frames} frames.\n\n| Metric | Before | After | Change |\n|---|---:|---:|---:|\n`
  for (const [name, v] of Object.entries(a.engines)) {
    const next = b.engines[name]
    if (!next) continue
    output += metric(name + ' Bot frame p95 (ms)', v.bot.p95, next.bot.p95) + '\n'
    output += metric(name + ' Task frame p95 (ms)', v.task.p95, next.task.p95) + '\n'
    output += metric(name + ' Task frames >33.4ms', v.task.over33ms, next.task.over33ms) + '\n'
  }
}
console.log(output)
