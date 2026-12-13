// Fixed, shell-free program the backend hands to a runtime's `panel` job, which
// is the generic "run this Node program on the agent" job (dashboards use it for
// panel scripts). The runtime signs itself in and Ngertiin holds no provider
// token, so only the runtime can read its own credential — this program reads it
// in place, asks the provider for the account's usage windows, and prints one
// sentinel line carrying the provider's response. The credential itself never
// leaves the runtime, and any message that could echo it back is redacted.
//
// The job runs with a cleared environment — the runtime hands it PATH, HOME and
// TMPDIR and nothing else — so HOME is where the agent's own sign-in lives, and
// there is no configuration override to consult.
//
// Desktop matches the exact error 'Sign in required' (quotaSignedOut in
// apps/web/src/lib/runtimeQuota.ts) to warn before a message is sent to a
// signed-out agent; rewording it here turns that warning off.
export const RUNTIME_QUOTA_PROBE = String.raw`
const { access, readFile } = await import('node:fs/promises');
const { homedir } = await import('node:os');
const { join } = await import('node:path');
const { pathToFileURL } = await import('node:url');
const SENTINEL = '__NGERTIIN_QUOTA__';
const MAX_BODY_CHARS = 200000;
let token = '';
let asked = false;
// The signed-in account's own id, hashed below: only the hash leaves the runtime.
let accountId = '';
const safe = text => (token ? String(text).split(token).join('[REDACTED]') : String(text));
const read = path => readFile(path, 'utf8').then(JSON.parse, () => null);
const exists = path => access(path).then(() => true, () => false);

async function lookup() {
  const params = await read(join(process.argv[2] ?? '.', 'params.json'));
  let url;
  let headers;
  let plan;
  if (params && params.provider === 'grok') {
    // Grok reports its own billing over ACP, so its credential stays inside Grok.
    const { spawn } = await import('node:child_process');
    const billing = await new Promise((resolve, reject) => {
      const child = spawn('grok', ['agent', '--no-leader', 'stdio'], {
        env: { ...process.env, GROK_DISABLE_AUTOUPDATER: '1' },
        stdio: ['pipe', 'pipe', 'ignore'],
      });
      const send = message => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
      const done = (error, result) => { clearTimeout(timer); child.kill(); error ? reject(error) : resolve(result); };
      const timer = setTimeout(() => done(new Error('Grok did not answer')), 10000);
      let buffer = '';
      child.on('error', error => done(error));
      child.stdout.on('data', chunk => {
        buffer += chunk;
        for (let end; (end = buffer.indexOf('\n')) >= 0; buffer = buffer.slice(end + 1)) {
          let message;
          try { message = JSON.parse(buffer.slice(0, end)); } catch { continue; }
          if (message.id === 1) send({ id: 2, method: '_x.ai/billing', params: {} });
          if (message.id === 2) done(message.error && new Error(message.error.message), message.result);
        }
      });
      send({ id: 1, method: 'initialize', params: { protocolVersion: 1, clientCapabilities: {} } });
    }).catch(error => ({ error: String(error.message) }));
    if (billing.error)
      return /Authentication required/.test(billing.error) ? { error: 'Sign in required' } : { error: billing.error.slice(0, 200) };
    asked = true;
    return { usage: billing, ...(typeof billing.subscription_tier === 'string' ? { plan: billing.subscription_tier } : {}) };
  }
  if (params && params.provider === 'codex') {
    const auth = await read(join(homedir(), '.codex', 'auth.json'));
    const tokens = auth && auth.tokens;
    if (!tokens || typeof tokens.access_token !== 'string' || !tokens.access_token)
      return { error: 'Subscription usage is unavailable for API-key runtimes' };
    token = tokens.access_token;
    try {
      const claims = JSON.parse(Buffer.from(String(tokens.id_token).split('.')[1], 'base64url').toString('utf8'));
      const openai = claims['https://api.openai.com/auth'] || {};
      // A ChatGPT workspace is shared, so its user names the quota too.
      if (typeof openai.chatgpt_account_id === 'string' && openai.chatgpt_account_id && typeof openai.chatgpt_user_id === 'string' && openai.chatgpt_user_id)
        accountId = openai.chatgpt_account_id + ':' + openai.chatgpt_user_id;
    } catch {}
    url = 'https://chatgpt.com/backend-api/wham/usage';
    headers = {
      authorization: 'Bearer ' + token,
      ...(typeof tokens.account_id === 'string' && tokens.account_id ? { 'chatgpt-account-id': tokens.account_id } : {}),
    };
  } else {
    return lookupClaudeSdk();
  }
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(10000) });
  // Only now: a fetch that never came back is a network failure, not the
  // provider answering, and it costs nothing to ask again soon.
  asked = true;
  if (!response.ok) return { error: 'HTTP ' + response.status, asked: true };
  const body = await response.text();
  if (body.length > MAX_BODY_CHARS) return { error: 'Usage response was too large', asked: true };
  const { createHash } = await import('node:crypto');
  const provider = params && params.provider === 'codex' ? 'codex' : 'claude-code';
  const accountKey = accountId && createHash('sha256').update(provider + ':' + accountId).digest('hex').slice(0, 16);
  return { usage: JSON.parse(body), ...(plan ? { plan } : {}), ...(accountKey ? { accountKey } : {}) };
}

async function lookupClaudeSdk() {
  const home = homedir();
  const configDir = process.env.CLAUDE_CONFIG_DIR || join(home, '.claude');
  // An API key (claude-login.mjs puts it in Claude's own settings) outranks every
  // sign-in for the agent, and like a Codex key it has no plan to read.
  const settings = await read(join(configDir, 'settings.json'));
  if (settings && settings.env && typeof settings.env.ANTHROPIC_API_KEY === 'string' && settings.env.ANTHROPIC_API_KEY)
    return { error: 'Subscription usage is unavailable for API-key runtimes' };

  const candidates = [
    ...(process.env.NGERTIIN_CLAUDE_SDK_PATH ? [process.env.NGERTIIN_CLAUDE_SDK_PATH] : []),
    '/opt/ngertiin-claude-agent-acp/node_modules/@anthropic-ai/claude-agent-sdk/sdk.mjs',
  ];
  let sdk = null;
  for (const candidate of candidates) {
    if (await exists(candidate)) {
      sdk = await import(pathToFileURL(candidate).href);
      break;
    }
  }
  if (!sdk) {
    try {
      sdk = await import('@anthropic-ai/claude-agent-sdk');
    } catch {
      return { error: 'Claude Agent SDK is unavailable for usage lookup' };
    }
  }
  if (typeof sdk.query !== 'function')
    return { error: 'Claude Agent SDK is unavailable for usage lookup' };

  const managedPath =
    process.platform === 'darwin'
      ? '/Library/Application Support/ClaudeCode/managed-mcp.json'
      : process.platform === 'win32'
        ? 'C:\\Program Files\\ClaudeCode\\managed-mcp.json'
        : '/etc/claude-code/managed-mcp.json';
  const managedMcp = await exists(managedPath);
  const abortController = new AbortController();
  const timer = setTimeout(() => abortController.abort(), 20000);
  try {
    const prompt = (async function* () {
      if (!abortController.signal.aborted) {
        await new Promise(resolve => abortController.signal.addEventListener('abort', resolve, { once: true }));
      }
    })();
    const q = sdk.query({
      prompt,
      options: {
        persistSession: false,
        abortController,
        settingSources: ['user'],
        settings: { disableAllHooks: true },
        allowedTools: [],
        mcpServers: {},
        ...(managedMcp ? {} : { strictMcpConfig: true }),
        env: {
          ...process.env,
          HOME: home,
          CLAUDE_CONFIG_DIR: configDir,
          ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
          CLAUDE_CODE_AUTO_CONNECT_IDE: '0',
          CLAUDE_CODE_IDE_SKIP_AUTO_INSTALL: '1',
        },
        stderr: () => {},
      },
    });
    const init = await q.initializationResult();
    const account = init && init.account;
    const hasApiKey = Boolean(account && typeof account.apiKeySource === 'string' && account.apiKeySource && account.apiKeySource !== 'none');
    if (hasApiKey) {
      asked = true;
      return { error: 'Subscription usage is unavailable for API-key runtimes', asked: true };
    }
    if (account && typeof account.apiProvider === 'string' && account.apiProvider !== 'firstParty') {
      asked = true;
      return { error: 'Usage is managed by the configured model provider', asked: true };
    }
    if (account && account.tokenSource === 'none' && !account.email && !account.subscriptionType) {
      asked = true;
      return { error: 'Sign in required', asked: true };
    }
    const usageFn = q && q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET;
    if (typeof usageFn !== 'function')
      return { error: 'Claude Agent SDK does not expose usage lookup' };
    const response = await usageFn.call(q, { skipBehaviors: true });
    asked = true;
    if (!response || !response.rate_limits_available || !response.rate_limits)
      return { error: 'Subscription usage is unavailable for this account', asked: true };

    const config = await read(join(home, '.claude.json'));
    const uuid = config && config.oauthAccount && config.oauthAccount.accountUuid;
    accountId = (typeof uuid === 'string' && uuid) || (account && typeof account.email === 'string' && account.email) || '';
    const { createHash } = await import('node:crypto');
    const accountKey = accountId && createHash('sha256').update('claude-code:' + accountId).digest('hex').slice(0, 16);
    const plan =
      (typeof response.subscription_type === 'string' && response.subscription_type) ||
      (account && typeof account.subscriptionType === 'string' && account.subscriptionType) ||
      undefined;
    return { usage: response.rate_limits, ...(plan ? { plan } : {}), ...(accountKey ? { accountKey } : {}) };
  } finally {
    clearTimeout(timer);
    if (!abortController.signal.aborted) abortController.abort();
  }
}

let result;
try {
  result = await lookup();
} catch (error) {
  result = { error: safe(error && error.message ? error.message : error).slice(0, 200), asked };
}
// stdout is a pipe, so the write must land before the process exits.
process.stdout.write(SENTINEL + JSON.stringify(result) + '\n', () => process.exit(0));
`
