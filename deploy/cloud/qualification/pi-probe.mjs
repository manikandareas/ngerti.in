// Disposable, synthetic input only. Exercise the pinned Pi client with a loopback
// completion and a real tool invocation. No supplier key or external inference.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const dir = mkdtempSync(join(tmpdir(), 'ng-pi-'))
const agent = join(dir, '.pi', 'agent')
mkdirSync(agent, { recursive: true })
const model = 'deepseek-flash-test'
let calls = 0
let done = false
let cancel = false
let cancelSeen = false
const server = createServer(async (req, res) => {
  if (
    req.url !== '/internal/llm-proxy/managed/custom-openai/chat/completions' ||
    req.headers.authorization !== 'Bearer fixture-no-key'
  ) {
    res.writeHead(403).end()
    return
  }
  let body = ''
  for await (const part of req) body += part
  const ask = JSON.parse(body)
  if (ask.model !== model || !ask.stream || !ask.stream_options?.include_usage) {
    res.writeHead(400).end()
    return
  }
  if (cancel) {
    cancelSeen = true
    return
  }
  calls++
  if (calls > 2) return res.writeHead(409).end()
  const tool = calls === 1
  const command = "awk -F, 'NR>1 {s+=$2} END {print s}' sales.csv > report.txt && cat report.txt"
  const delta = tool
    ? {
        role: 'assistant',
        tool_calls: [
          {
            index: 0,
            id: 'call_synthetic',
            type: 'function',
            function: { name: 'bash', arguments: JSON.stringify({ command }) },
          },
        ],
      }
    : { role: 'assistant', content: 'Report generated.' }
  if (!tool)
    done = ask.messages.some((m) => m.role === 'tool' && JSON.stringify(m.content).includes('47'))
  const frame = {
    id: 'chatcmpl-fixture-' + calls,
    object: 'chat.completion.chunk',
    created: 1700000000,
    model,
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  for (const chunk of [
    { choices: [{ index: 0, delta, finish_reason: null }] },
    { choices: [{ index: 0, delta: {}, finish_reason: tool ? 'tool_calls' : 'stop' }] },
    {
      choices: [],
      usage: {
        prompt_tokens: 100,
        completion_tokens: 10,
        total_tokens: 110,
        prompt_tokens_details: { cached_tokens: 0 },
      },
    },
  ])
    res.write('data: ' + JSON.stringify({ ...frame, ...chunk }) + '\n\n')
  res.end('data: [DONE]\n\n')
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const baseUrl =
  'http://127.0.0.1:' + server.address().port + '/internal/llm-proxy/managed/custom-openai'
const profile = {
  providers: {
    'custom-openai': {
      baseUrl,
      api: 'openai-completions',
      apiKey: '$NGERTIIN_LLM_PROXY_TOKEN',
      models: [
        {
          id: model,
          input: ['text'],
          contextWindow: 128000,
          maxTokens: 16000,
          reasoning: false,
          compat: {
            supportsStore: false,
            supportsDeveloperRole: false,
            supportsReasoningEffort: false,
            supportsUsageInStreaming: true,
            maxTokensField: 'max_tokens',
            supportsStrictMode: false,
          },
        },
      ],
    },
  },
}
writeFileSync(join(agent, 'models.json'), JSON.stringify(profile))
writeFileSync(join(agent, 'settings.json'), JSON.stringify({ retry: { enabled: false } }))
writeFileSync(join(dir, 'sales.csv'), 'item,amount\nApples,23\nTea,24\n')
async function execute() {
  const p = spawn(
    'pi',
    [
      '--no-session',
      '--no-extensions',
      '--no-skills',
      '--no-prompt-templates',
      '--no-themes',
      '--tools',
      'bash',
      '--provider',
      'custom-openai',
      '--model',
      model,
      '-p',
      'Total sales.csv in report.txt',
    ],
    {
      cwd: dir,
      env: {
        HOME: dir,
        PATH: process.env.PATH,
        PI_CODING_AGENT_DIR: agent,
        PI_SKIP_VERSION_CHECK: '1',
        NGERTIIN_LLM_PROXY_TOKEN: 'fixture-no-key',
      },
      stdio: 'ignore',
      timeout: 25_000,
    },
  )
  const exit = once(p, 'exit')
  if (cancel) {
    for (let n = 0; n < 120 && !cancelSeen && p.exitCode === null; n++) await delay(100)
    if (cancelSeen) p.kill('SIGTERM')
  }
  return exit
}
try {
  const [code] = await execute()
  const tool =
    code === 0 &&
    calls === 2 &&
    done &&
    readFileSync(join(dir, 'report.txt'), 'utf8').trim() === '47'
  cancel = true
  const [stopCode, signal] = await execute()
  const interrupted = cancelSeen && (signal === 'SIGTERM' || stopCode !== 0)
  console.log(JSON.stringify({ tool, calls, cancelSeen, interrupted }))
  if (!tool || !interrupted) process.exitCode = 1
} finally {
  server.closeAllConnections()
  server.close()
  rmSync(dir, { recursive: true, force: true })
}
