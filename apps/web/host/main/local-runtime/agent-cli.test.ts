import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { parseCodexLoginStatus, probeAgentCli } from './agent-cli.ts'
import { parseOpenCodeAuthList } from './agent-cli-opencode.ts'
import { piProxyModels } from './pi-models.ts'

test('an inconclusive OpenCode check cannot create an account', () => {
  for (const text of ['not JSON', '{}', '[{"connections":[null,{}]}]', '[{"connections":[]}]'])
    assert.notEqual(parseOpenCodeAuthList(text).loggedIn, true)
})

test('Pi reports built-in chat models even without a local login', async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ngertiin-pi-'))

  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'dist/bundle/cli.js')
  const data = path.join(dir, 'node_modules/@earendil-works/pi-ai/dist/providers/data')

  assert.equal(await piProxyModels(file), undefined)
  mkdirSync(data, { recursive: true })
  for (const provider of ['anthropic', 'openai']) {
    const entries = {
      'chat:available': { id: 'available', provider },
      'classifier:other': { id: 'other', provider },
    }

    writeFileSync(path.join(data, provider + '.json'), JSON.stringify({ group: entries }))
  }
  assert.deepEqual(await piProxyModels(file), ['openai/available', 'anthropic/available'])
  assert.deepEqual(await piProxyModels(path.join(dir, 'pi.cmd')), [
    'openai/available',
    'anthropic/available',
  ])
})

// Real child processes make sure the status command sees the runtime environment,
// rather than merely checking the object we intended to pass to execFile.
test(
  'Claude reports the one-year credential selected by its runtime home',
  { skip: process.platform === 'win32' },
  async (t) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ngertiin-claude-token-'))

    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const agentHome = path.join(dir, 'claude-home')
    const expiresAt = new Date(Date.now() + 86_400_000).toISOString()

    mkdirSync(agentHome)
    writeFileSync(path.join(dir, 'claude'), '#!/bin/sh\nprintf "2.1.0\\n"\n', { mode: 0o700 })
    writeFileSync(
      path.join(agentHome, '.ngertiin-oauth-token.json'),
      JSON.stringify({ token: 'fixture-one-year', expiresAt }),
    )
    writeFileSync(
      path.join(agentHome, '.claude.json'),
      JSON.stringify({ oauthAccount: { accountUuid: 'previous-account' } }),
    )

    const cli = await probeAgentCli('claude-code', { PATH: dir, HOME: dir }, agentHome)

    assert.equal(cli.installed, true)
    assert.ok(cli.installed && cli.loggedIn)
    assert.equal(cli.credentialExpiresAt, expiresAt)
    assert.equal(cli.accountKey, undefined)
    assert.doesNotMatch(JSON.stringify(cli), /fixture-one-year|previous-account/)
  },
)

test(
  'Codex auth probes use the isolated home and exclude shell API credentials',
  {
    skip: process.platform === 'win32',
  },
  async (t) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ngertiin-cli-probe-'))

    t.after(() => rmSync(dir, { recursive: true, force: true }))
    // A shebang cannot contain the spaces in the macOS session Node path.
    const node = `'${process.execPath.replaceAll("'", "'\\''")}'`
    const source = `#!/bin/sh
exec ${node} - "$@" <<'NGERTIIN_TEST_JS'
if (process.argv.includes('--version')) console.log('2.1.0');
else {
  const e = process.env;
  if (e.ANTHROPIC_API_KEY || e.OPENAI_API_KEY) throw new Error('shell credential leaked');
  console.log(e.CODEX_HOME === ${JSON.stringify(path.join(dir, 'isolated'))}
    ? 'Logged in using ChatGPT' : 'Not logged in');
}
NGERTIIN_TEST_JS
`

    for (const command of ['claude', 'codex'])
      writeFileSync(path.join(dir, command), source, { mode: 0o700 })
    const env = {
      PATH: dir,
      HOME: dir,
      CLAUDE_CONFIG_DIR: path.join(dir, 'personal'),
      ANTHROPIC_API_KEY: 'shell-only',
      OPENAI_API_KEY: 'shell-only',
    }
    const isolated = path.join(dir, 'isolated')

    assert.deepEqual(await probeAgentCli('codex', env, isolated), {
      installed: true,
      path: path.join(dir, 'codex'),
      version: '2.1.0',
      loggedIn: true,
      account: 'ChatGPT',
    })
    const unavailable = await probeAgentCli('claude-code', env, undefined)

    assert.equal(unavailable.installed && unavailable.loggedIn, null)
  },
)

test(
  'a Claude login is read from its credential, never by running claude auth status',
  { skip: process.platform === 'win32' },
  async (t) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ngertiin-cli-tokens-'))

    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const node = `'${process.execPath.replaceAll("'", "'\\''")}'`

    writeFileSync(
      path.join(dir, 'claude'),
      // `claude auth status` refreshes an expired token and can lose the rotated one.
      `#!/bin/sh\ncase "$*" in *auth*) : > ${JSON.stringify(path.join(dir, 'auth-ran'))};; esac\nexec ${node} -e 'console.log("2.1.0")'\n`,
      { mode: 0o700 },
    )
    const authRan = path.join(dir, 'auth-ran')

    // The sentinel must work with PATH limited to the fake CLI.
    execFileSync(path.join(dir, 'claude'), ['auth', 'status'], { env: { PATH: dir } })
    assert.equal(existsSync(authRan), true)
    rmSync(authRan)
    const home = path.join(dir, 'claude-home')
    const credential = path.join(home, '.credentials.json')
    const env = { PATH: dir, HOME: dir }

    mkdirSync(home)
    writeFileSync(credential, JSON.stringify({ claudeAiOauth: { subscriptionType: 'team' } }))
    const gone = await probeAgentCli('claude-code', env, home)

    assert.equal(gone.installed && gone.loggedIn, false)
    writeFileSync(
      credential,
      JSON.stringify({ claudeAiOauth: { refreshToken: 'r', subscriptionType: 'team' } }),
    )
    const kept = await probeAgentCli('claude-code', env, home)

    assert.equal(kept.installed && kept.loggedIn, true)
    writeFileSync(
      path.join(home, '.claude.json'),
      JSON.stringify({ oauthAccount: { emailAddress: 'a@example.com' } }),
    )
    assert.deepEqual(await probeAgentCli('claude-code', env, home), {
      installed: true,
      path: path.join(dir, 'claude'),
      version: '2.1.0',
      loggedIn: true,
      account: 'a@example.com',
      plan: 'team',
    })
    assert.equal(existsSync(authRan), false)
  },
)

test(
  'Grok Build and DSH are signed in once their credential file is in the agent home',
  { skip: process.platform === 'win32' },
  async (t) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ngertiin-cli-credential-'))
    const home = path.join(dir, 'home')

    t.after(() => rmSync(dir, { recursive: true, force: true }))
    for (const command of ['grok', 'dsh'])
      writeFileSync(path.join(dir, command), '#!/bin/sh\necho 1.0.46\n', { mode: 0o700 })
    const env = { PATH: dir, HOME: dir }
    const files = {
      grok: path.join(home, '.grok', 'auth.json'),
      dsh: path.join(home, '.dsh', '.credentials.yaml'),
    }

    for (const provider of ['grok', 'dsh'] as const) {
      const loggedIn = async (agentHome: string | undefined) => {
        const cli = await probeAgentCli(provider, env, agentHome)

        return cli.installed ? cli.loggedIn : undefined
      }

      assert.deepEqual(await probeAgentCli(provider, env, home), {
        installed: true,
        path: path.join(dir, provider),
        version: '1.0.46',
        loggedIn: false,
      })
      mkdirSync(path.dirname(files[provider]), { recursive: true })
      writeFileSync(files[provider], '{}')
      assert.equal(await loggedIn(home), false, 'an empty login is not a sign-in')
      writeFileSync(files[provider], '{"xai":{"type":"oauth"}}')
      assert.equal(await loggedIn(home), true)
      assert.equal(await loggedIn(undefined), null)
    }
  },
)

test(
  'OpenCode 1.x requires a credential in its isolated home',
  { skip: process.platform === 'win32' },
  async (t) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ngertiin-cli-opencode1-'))
    const home = path.join(dir, 'home')

    t.after(() => rmSync(dir, { recursive: true, force: true }))
    // OpenCode 1.x: no auth.json in a clean home, and `auth list` rejects the 2.x flags.
    writeFileSync(
      path.join(dir, 'opencode'),
      '#!/bin/sh\nif [ "$1" = --version ]; then echo 1.19.6; exit; fi\necho "opencode auth list" >&2\nexit 1\n',
      { mode: 0o700 },
    )

    assert.deepEqual(await probeAgentCli('opencode', { PATH: dir, HOME: dir }, home), {
      installed: true,
      path: path.join(dir, 'opencode'),
      version: '1.19.6',
      loggedIn: false,
    })
    const data = path.join(home, '.local', 'share', 'opencode')

    mkdirSync(data, { recursive: true })
    writeFileSync(
      path.join(data, 'auth.json'),
      JSON.stringify({ test: { type: 'api', key: 'fake' } }),
    )
    const status = await probeAgentCli('opencode', { PATH: dir, HOME: dir }, home)

    assert.ok(status.installed && status.loggedIn)
  },
)

test(
  'OpenCode 2.x requires a connected integration and names the account',
  { skip: process.platform === 'win32' },
  async (t) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ngertiin-cli-opencode2-'))
    const home = path.join(dir, 'home')
    const listing = path.join(dir, 'listing.json')
    const ran = path.join(dir, 'args')

    t.after(() => rmSync(dir, { recursive: true, force: true }))
    writeFileSync(
      path.join(dir, 'opencode'),
      `#!/bin/sh\nif [ "$1" = --version ]; then echo opencode v2.1.4; exit; fi\necho "$@" "HOME=$HOME" > '${ran}'\n/bin/cat '${listing}'\n`,
      { mode: 0o700 },
    )
    const env = { PATH: dir, HOME: dir }
    const probe = () => probeAgentCli('opencode', env, home)

    writeFileSync(listing, '[]')
    assert.deepEqual(await probe(), {
      installed: true,
      path: path.join(dir, 'opencode'),
      version: '2.1.4',
      loggedIn: false,
    })
    assert.equal(
      readFileSync(ran, 'utf8').trim(),
      `auth list --standalone --format json HOME=${home}`,
      'asked with a private server, in the agent home rather than the shell’s',
    )

    writeFileSync(
      listing,
      JSON.stringify([
        { id: 'anthropic', name: 'Anthropic', connections: [] },
        {
          id: 'opencode',
          name: 'OpenCode Console',
          connections: [{ type: 'credential', label: 'Work' }],
        },
      ]),
    )
    assert.deepEqual(await probe(), {
      installed: true,
      path: path.join(dir, 'opencode'),
      version: '2.1.4',
      loggedIn: true,
      account: 'OpenCode Console',
    })
  },
)

test('a Codex API key login says so without the part of the key Codex prints', () => {
  assert.deepEqual(parseCodexLoginStatus('Logged in using an API key - sk-proj-***67890\n'), {
    loggedIn: true,
    apiKey: true,
  })
  // What codex-cli 0.164 prints for a key.
  assert.deepEqual(
    parseCodexLoginStatus(
      'API key configured - sk-proj-***67890\nAuthentication is checked when you send a request.\n',
    ),
    { loggedIn: true, apiKey: true },
  )
  assert.deepEqual(parseCodexLoginStatus('Logged in using ChatGPT'), {
    loggedIn: true,
    account: 'ChatGPT',
  })
})

test(
  'Antigravity status uses its CLI in the prepared home, never an OAuth file',
  { skip: process.platform === 'win32' },
  async (t) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ngertiin-agy-cli-'))
    const home = path.join(dir, 'runtime')

    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const file = path.join(dir, 'agy')

    writeFileSync(
      file,
      '#!/bin/sh\nif [ "$1" = "--version" ]; then echo 1.5.0; elif [ "$HOME" = "' +
        home +
        '" ]; then echo Gemini; else echo wrong-home >&2; exit 1; fi\n',
      { mode: 0o700 },
    )
    assert.deepEqual(await probeAgentCli('antigravity', { HOME: dir, PATH: dir }, home), {
      installed: true,
      path: file,
      version: '1.5.0',
      loggedIn: true,
    })
    const unknown = await probeAgentCli('antigravity', { HOME: dir, PATH: dir }, undefined)

    assert.equal(unknown.installed && unknown.loggedIn, null)
  },
)
