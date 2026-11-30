import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { patchClaudeAskUserQuestion } from '../image/claude-agent-acp/ask-user-question.mjs'
import { patchCodexUserInput } from '../image/codex-acp/ask-user-input.mjs'
import {
  NGERTIIN_QUESTION_ASKED,
  NGERTIIN_QUESTION_FAILED,
  ngertiinAskClaudeQuestion,
  ngertiinAskCodexQuestion,
  ngertiinAskInNgertiin,
  ngertiinDecisionArguments,
  ngertiinOffersDecisions,
  ngertiinRememberDecisionServer,
} from '../image/native-question.mjs'

const servers = [
  { name: 'ngertiin-credentials', type: 'http', url: 'https://api.test/mcp', headers: [] },
  {
    name: 'ngertiin-tools',
    type: 'http',
    url: 'https://api.test/mcp-tools',
    headers: [{ name: 'Authorization', value: 'Bearer from-session' }],
  },
]

function recorder(result = { content: [] }, ok = true) {
  const calls = []
  const request = async (url, init) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body), signal: init.signal })
    return { ok, json: async () => ({ jsonrpc: '2.0', id: 1, result }) }
  }
  return { calls, request }
}

test('AskUserQuestion registers a decision and tells Claude the answer comes later', async () => {
  ngertiinRememberDecisionServer(servers)
  const { calls, request } = recorder()
  const answer = await ngertiinAskClaudeQuestion(
    {
      questions: [
        {
          header: 'Region',
          question: 'Which region?',
          options: [{ label: 'us-east-1' }, { label: 'eu-west-1', description: 'EU' }],
          multiSelect: true,
        },
      ],
    },
    {},
    request,
  )

  assert.deepEqual(answer, { behavior: 'deny', message: NGERTIIN_QUESTION_ASKED })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'https://api.test/mcp-tools')
  assert.equal(calls[0].headers.authorization, 'Bearer from-session')
  assert.deepEqual(calls[0].body.params, {
    name: 'request_user_decision',
    arguments: {
      label: 'Region',
      category: 'preference',
      question: 'Which region?',
      body: 'Which region?',
      options: ['us-east-1', 'eu-west-1'],
      multiSelect: true,
    },
  })
})

test('the current credential file wins over the session header', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ngertiin-question-'))
  try {
    writeFileSync(join(dir, 'NGERTIIN_TOKEN'), 'rotated\n')
    ngertiinRememberDecisionServer(servers)
    const { calls, request } = recorder()

    await ngertiinAskClaudeQuestion(
      { questions: [{ question: 'Proceed?' }] },
      { OPENAB_CREDENTIALS_DIR: dir },
      request,
    )
    assert.equal(calls[0].headers.authorization, 'Bearer rotated')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a failed registration tells the agent to ask with request_user_decision', async () => {
  ngertiinRememberDecisionServer(servers)
  for (const { request } of [
    recorder({ isError: true, content: [] }),
    recorder(undefined, false),
    { request: async () => Promise.reject(new Error('offline')) },
  ]) {
    const answer = await ngertiinAskClaudeQuestion(
      { questions: [{ question: 'Proceed?' }] },
      {},
      request,
    )

    assert.equal(answer.message, NGERTIIN_QUESTION_FAILED)
  }
  const { calls, request } = recorder()
  const empty = await ngertiinAskClaudeQuestion({ questions: [] }, {}, request)

  assert.equal(empty.message, NGERTIIN_QUESTION_FAILED)
  assert.equal(calls.length, 0)
})

test('a load without servers keeps the conversation server', async () => {
  ngertiinRememberDecisionServer(servers)
  ngertiinRememberDecisionServer(undefined)
  ngertiinRememberDecisionServer([])
  const { calls, request } = recorder()

  await ngertiinAskClaudeQuestion({ questions: [{ question: 'Proceed?' }] }, {}, request)
  assert.equal(calls[0].url, 'https://api.test/mcp-tools')
})

test('request_user_input answers every question with the next step', async () => {
  ngertiinRememberDecisionServer(servers)
  const { calls, request } = recorder()
  const response = await ngertiinAskCodexQuestion(
    {
      questions: [
        {
          id: 'db',
          header: 'Database',
          question: 'Which database?',
          options: [{ label: 'Postgres' }, { label: 'MySQL' }],
        },
        { id: 'name', header: 'Name', question: 'Project name?', options: null },
      ],
    },
    {},
    request,
  )

  assert.deepEqual(response, {
    answers: {
      db: { answers: [NGERTIIN_QUESTION_ASKED] },
      name: { answers: [NGERTIIN_QUESTION_ASKED] },
    },
  })
  assert.deepEqual(calls[0].body.params.arguments, {
    label: 'Database',
    category: 'preference',
    question: 'Which database?',
    body: '1. Which database? (Postgres / MySQL)\n2. Project name?',
    questions: [
      { question: 'Which database?', options: ['Postgres', 'MySQL'] },
      { question: 'Project name?' },
    ],
  })
})

test('decision arguments stay within request_user_decision limits', () => {
  const args = ngertiinDecisionArguments([
    {
      question: 'q'.repeat(2000),
      options: ['a', 'b', 'c', 'd', 'e', 'f'].map((o) => o.repeat(400)),
    },
  ])

  // One line in the card; the whole question in its body.
  assert.equal(args.question.length, 120)
  assert.ok(args.question.endsWith('…'))
  assert.equal(args.body, 'q'.repeat(2000))
  assert.equal(args.label.length, 80)
  assert.equal(args.options.length, 5)
  assert.ok(args.options.every((option) => option.length === 300))
  assert.equal(
    ngertiinDecisionArguments([{ question: 'Only one?', options: ['yes'] }]).options,
    undefined,
  )
})

test('the Claude patch keeps AskUserQuestion and asks through Ngertiin', () => {
  const source = [
    '        const mcpServers = {};',
    '        const disallowedTools = elicitationSupport.form ? [] : ["AskUserQuestion"];',
    '            if (toolName === "AskUserQuestion" && this.clientCapabilities?.elicitation?.form) {',
    '',
  ].join('\n')
  const patched = patchClaudeAskUserQuestion(source)

  assert.match(
    patched,
    /const mcpServers = \{\};\n {8}ngertiinRememberDecisionServer\(params\.mcpServers\);/,
  )
  assert.match(
    patched,
    /const disallowedTools = \[\.\.\.\(elicitationSupport\.form \|\| ngertiinOffersDecisions\(params\.mcpServers\) \? \[\] : \["AskUserQuestion"\]\), "Workflow", "ScheduleWakeup", "ReportFindings"\];/,
  )
  assert.match(
    patched,
    /!this\.clientCapabilities\?\.elicitation\?\.form\) \{\n.*ensureToolCallEmitted.*\n {16}return ngertiinAskClaudeQuestion\(toolInput\);\n {12}\}\n {12}if \(toolName === "AskUserQuestion" && this\.clientCapabilities/,
  )
  assert.throws(() => patchClaudeAskUserQuestion('nothing to patch'))
})

test('AskUserQuestion stays off for a session that cannot ask through Ngertiin', () => {
  assert.equal(ngertiinOffersDecisions(servers), true)
  assert.equal(ngertiinOffersDecisions([servers[0]]), false)
  assert.equal(ngertiinOffersDecisions(undefined), false)
})

test('a secret question is never asked in chat, so its answer cannot reach the model', async () => {
  ngertiinRememberDecisionServer(servers)
  const { calls, request } = recorder()
  const response = await ngertiinAskCodexQuestion(
    {
      questions: [
        { id: 'token', header: 'Token', question: 'Paste your API token', isSecret: true },
        { id: 'region', header: 'Region', question: 'Which region?' },
      ],
    },
    {},
    request,
  )

  assert.equal(calls.length, 0)
  assert.deepEqual(response, {
    answers: {
      token: { answers: [NGERTIIN_QUESTION_FAILED] },
      region: { answers: [NGERTIIN_QUESTION_FAILED] },
    },
  })
})

test('a hung tools server times out instead of holding the turn', async () => {
  ngertiinRememberDecisionServer(servers)
  const { calls, request: recorded } = recorder()

  await ngertiinAskInNgertiin([{ question: 'Proceed?' }], {}, recorded)
  assert.ok(calls[0].signal instanceof AbortSignal, 'every request carries a timeout signal')
  const hung = (_url, init) =>
    new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(init.signal.reason))
    })
  const started = Date.now()

  assert.equal(await ngertiinAskInNgertiin([{ question: 'Proceed?' }], {}, hung, 20), false)
  assert.ok(Date.now() - started < 5_000)
})

test('a revoked credential file fails the question instead of using the session header', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ngertiin-question-'))
  try {
    ngertiinRememberDecisionServer(servers)
    const { calls, request } = recorder()
    const missing = await ngertiinAskClaudeQuestion(
      { questions: [{ question: 'Proceed?' }] },
      { OPENAB_CREDENTIALS_DIR: dir },
      request,
    )

    writeFileSync(join(dir, 'NGERTIIN_TOKEN'), '\n')
    const empty = await ngertiinAskClaudeQuestion(
      { questions: [{ question: 'Proceed?' }] },
      { OPENAB_CREDENTIALS_DIR: dir },
      request,
    )

    assert.equal(missing.message, NGERTIIN_QUESTION_FAILED)
    assert.equal(empty.message, NGERTIIN_QUESTION_FAILED)
    assert.equal(calls.length, 0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the Codex patch asks through Ngertiin at both server handoffs and the user input call', () => {
  const servers = '    const requestedMcpServers = request.mcpServers ?? [];'
  const userInput = [
    '  async handleUserInput(params) {',
    '    if (!clientSupportsFormElicitation(this.clientCapabilities)) {',
    '      return { answers: {} };',
    '    }',
  ].join('\n')
  const source = [servers, 'newSession();', servers, 'loadSession();', userInput, ''].join('\n')
  const patched = patchCodexUserInput(source)

  assert.equal(patched.split('ngertiinRememberDecisionServer(request.mcpServers);').length, 3)
  assert.match(patched, /return await ngertiinAskCodexQuestion\(params\);/)
  assert.doesNotMatch(patched, /return \{ answers: \{\} \};/)
  // An anchor that moved, vanished or appears more often fails the build.
  assert.throws(() => patchCodexUserInput([servers, userInput].join('\n')))
  assert.throws(() => patchCodexUserInput([servers, servers, userInput, userInput].join('\n')))
  assert.throws(() => patchCodexUserInput('nothing to patch'))
})
