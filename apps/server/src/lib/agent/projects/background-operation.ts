import { z } from 'zod'
import { quoteProjectArgument as quote } from './host'

const phases = [
  'Counting objects',
  'Compressing objects',
  'Receiving objects',
  'Resolving deltas',
  'Updating files',
  'Downloading attachment',
] as const

export const backgroundReceipt = z.discriminatedUnion('state', [
  z.object({ state: z.literal('unknown') }),
  z.object({
    state: z.enum(['starting', 'running', 'cancelling']),
    heartbeat: z.number(),
    startedAt: z.number(),
    phase: z.enum(phases).optional(),
    percent: z.number().int().min(0).max(100).optional(),
  }),
  z.object({
    state: z.enum(['succeeded', 'failed', 'cancelled']),
    exitCode: z.number().int().min(0).max(255),
    output: z.string().max(1024).optional(),
  }),
])
export type BackgroundReceipt = z.infer<typeof backgroundReceipt>

// A private host worker owns the exact child process group. Disconnecting the
// short management stream does not kill it; cancellation is a marker consumed
// by that worker, never a backend-issued signal to a saved/reusable PID.
const WORKER = String.raw`
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const [receipt, encoded] = process.argv.slice(-2);
const input = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
const file = name => path.join(receipt, name);
const atomic = (name, value) => {
  fs.writeFileSync(file(name + '.tmp'), value, { mode: 0o600 });
  fs.renameSync(file(name + '.tmp'), file(name));
};
const startedAt = Date.now();
let child, timer, cancelAt = 0, phase, percent, finished = false, output = '';
const captureOutput = input.kind === 'file_import';
const cancelled = () => fs.existsSync(file('cancel'));
const state = () => atomic('progress', JSON.stringify({ state: cancelAt ? 'cancelling' : 'running', heartbeat: Date.now(), startedAt, phase, percent }));
const terminal = (kind, code) => {
  if (finished) return;
  finished = true;
  clearInterval(timer);
  // One atomic final receipt; a partial or stale heartbeat never claims success.
  atomic('result', JSON.stringify({ state: kind, exitCode: code, ...(captureOutput ? {output} : {}) }));
};
if (cancelled()) { terminal('cancelled', 130); process.exit(0); }
const signal = name => {
  if (!child?.pid) return;
  try { process.kill(-child.pid, name); } catch (error) { if (error.code !== 'ESRCH') throw error; }
};
const groupAlive = () => {
  if (!child?.pid) return false;
  try { process.kill(-child.pid, 0); return true; } catch (error) { if (error.code === 'ESRCH') return false; throw error; }
};
const tick = () => {
  if (cancelled() && !cancelAt) { cancelAt = Date.now(); signal('SIGTERM'); }
  if (cancelAt && Date.now() - cancelAt >= 1500) signal('SIGKILL');
  state();
};
child = spawn('sh', ['-c', input.command], { detached: true, stdio: ['ignore', captureOutput ? 'pipe' : 'ignore', 'pipe'], ...(captureOutput ? {env: {...process.env, NGERTIIN_PROJECT_RECEIPT: receipt}} : {}) });
child.stdout?.on('data', chunk => { output = (output + chunk.toString()).slice(0, 1024); });
let tail = '';
child.stderr.on('data', chunk => {
  if (input.kind !== 'clone' && !captureOutput) return;
  tail = (tail + chunk.toString()).slice(-4096);
  const chunks = tail.split(/[\r\n]/);
  tail = chunks.pop() || '';
  for (const line of chunks) {
    const match = captureOutput ? /^(Downloading attachment):\s*(\d{1,3})%/.exec(line) : /(?:^|remote:\s*)(Counting objects|Compressing objects|Receiving objects|Resolving deltas|Updating files):\s*(\d{1,3})%/.exec(line);
    if (match && Number(match[2]) <= 100) { phase = match[1]; percent = Number(match[2]); }
  }
});
child.on('error', () => terminal('failed', 127));
child.on(captureOutput ? 'close' : 'exit', (code, cause) => {
  if (finished) return;
  child.stderr.destroy();
  if (!cancelAt) { terminal(code === 0 ? 'succeeded' : 'failed', code ?? 1); return; }
  // A descendant still in the owned group must not be able to keep working
  // after a confirmed cancellation. If it cannot be confirmed dead, no final receipt.
  const deadline = Date.now() + 5000;
  const settle = () => {
    if (!groupAlive()) { terminal(code === 0 && !cause ? 'succeeded' : 'cancelled', code === 0 && !cause ? 0 : 130); return; }
    if (Date.now() >= deadline) { clearInterval(timer); process.exit(1); }
    signal('SIGKILL');
    setTimeout(settle, 100);
  };
  settle();
});
state();
timer = setInterval(tick, 750);
`
const LAUNCH = String.raw`
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const [program, receipt, input] = process.argv.slice(-3);
const child = spawn(process.execPath, ['-e', program, '--', receipt, input], { detached: true, stdio: 'ignore' });
child.once('error', () => { process.exitCode = 1; });
child.once('spawn', () => {
  const now = Date.now();
  fs.writeFileSync(path.join(receipt, 'launch.tmp'), JSON.stringify({state:'starting', heartbeat:now, startedAt:now}), {mode:0o600});
  fs.renameSync(path.join(receipt, 'launch.tmp'), path.join(receipt, 'launch'));
  child.unref();
});
`

/** Only the initial backend claim is allowed to create a worker. Subsequent
 * calls read its receipt or request cancellation without launching anything. */
export function backgroundReceiptCommand(
  id: string,
  input?: { kind: string; command: string },
  cancel = false,
) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('Invalid operation receipt')
  const encoded = input && Buffer.from(JSON.stringify(input), 'utf8').toString('base64')

  return `umask 077
receipt="$HOME/.ngertiin/project-receipts/${id}"
${
  input
    ? `mkdir -p -- "$HOME/.ngertiin/project-receipts" || exit 76
if mkdir -- "$receipt" 2>/dev/null; then
  ${cancel ? 'touch "$receipt/cancel" || exit 76' : ':'}
  runner=$(command -v node || command -v bun) || exit 76
  "$runner" -e ${quote(LAUNCH)} -- ${quote(WORKER)} "$receipt" ${quote(encoded!)} || exit 76
fi`
    : ''
}
${cancel ? '[ ! -d "$receipt" ] || touch "$receipt/cancel" || exit 76' : ''}
if [ -f "$receipt/result" ]; then cat "$receipt/result"
elif [ -f "$receipt/status" ]; then
  # A pre-existing synchronous receipt remains readable, never re-executed.
  code=$(cat "$receipt/status"); case "$code" in ''|*[!0-9]*) exit 76;; esac
  if [ "$code" = 0 ]; then printf '{"state":"succeeded","exitCode":0}'; else printf '{"state":"failed","exitCode":%s}' "$code"; fi
elif [ -f "$receipt/progress" ] || [ -f "$receipt/launch" ]; then
  runner=$(command -v node || command -v bun) || exit 76
  "$runner" -e 'const fs=require("node:fs"); const root=process.argv.at(-1); const r=JSON.parse(fs.readFileSync(fs.existsSync(root+"/progress")?root+"/progress":root+"/launch","utf8")); process.stdout.write(JSON.stringify(Date.now()-r.heartbeat<(r.state==="starting"?15000:8000) && Date.now()>=r.heartbeat ? r : {state:"unknown"}))' -- "$receipt"
else printf '{"state":"unknown"}'; fi`
}
