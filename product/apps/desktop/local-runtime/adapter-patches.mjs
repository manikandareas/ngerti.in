import { ngertiinBoxDesktopMcpServers } from './box-desktop-mcp.mjs'
import { ngertiinAuthorizeComputerUse } from './computer-use-permission.mjs'
import { ngertiinDesktopClaudeEnv } from './claude-session-env.mjs'
import { ngertiinLocalSyncSkills } from './skills-sync.mjs'

const CODEX_HANDOFF = /ngertiinBridgeMcpServers\(request\.mcpServers( \?\? \[\])?\)/gu

function replaceOnce(source, anchor, replacement) {
  if (source.split(anchor).length !== 2)
    throw new Error(`Desktop adapter patch anchor moved: ${anchor.slice(0, 80)}`)

  return source.replace(anchor, () => replacement)
}

/**
 * Runs after ngertiin-runtime's own patch. The image keeps its MCP bridge and
 * skills sync at fixed Linux paths; on a desktop both live beside the adapter,
 * and the bridge runs on Electron's own Node.
 */
/** The MCP bridge beside the adapter, run on Electron's own Node. */
export function patchDesktopBridge(source) {
  const patched = replaceOnce(
    source,
    "args: ['/opt/ngertiin-runtime/mcp-http-bridge.mjs', server.url],",
    "args: [env.NGERTIIN_MCP_BRIDGE ?? '/opt/ngertiin-runtime/mcp-http-bridge.mjs', server.url],",
  )

  return replaceOnce(
    patched,
    "env: [{ name: 'OPENAB_CREDENTIALS_DIR', value: dir }],",
    "env: [{ name: 'OPENAB_CREDENTIALS_DIR', value: dir }, { name: 'ELECTRON_RUN_AS_NODE', value: '1' }],",
  )
}

/**
 * The image's ACP shim, for Grok Build, OpenCode and DeepSeek Harness: the same bridge as the
 * adapters (in its own module), and the desktop's skills sync.
 */
export function patchDesktopShim(source) {
  const patched = replaceOnce(
    source,
    'await ngertiinSyncRuntimeSkills(message.params)',
    'await ngertiinLocalSyncSkills(message.params)',
  )

  // Appended: a declaration hoists, and the shim's #! line has to stay first.
  return `${patched}\n${ngertiinLocalSyncSkills.toString()}\n`
}

export function patchDesktopAdapter(source, provider) {
  let patched = patchDesktopBridge(source)
  if (!patched.includes('await ngertiinSyncRuntimeSkills(params);'))
    throw new Error('Desktop adapter patch anchor moved: skills sync')
  patched = patched.replaceAll(
    'await ngertiinSyncRuntimeSkills(params);',
    'await ngertiinLocalSyncSkills(params);',
  )
  if (provider === 'claude-code') {
    // A Linux Box gives every session a `ngertiin-desktop` server on its own desktop.
    patched = replaceOnce(
      patched,
      'for (const server of ngertiinBridgeMcpServers(params.mcpServers)) {',
      'for (const server of ngertiinBoxDesktopMcpServers(ngertiinBridgeMcpServers(params.mcpServers), params._meta?.claudeCode?.options?.env, process.env)) {',
    )
    patched = replaceOnce(
      patched,
      'const isolated = ngertiinSessionHomeEnv(sessionEnv, runtimeEnv)',
      'const isolated = ngertiinDesktopClaudeEnv(ngertiinSessionHomeEnv(sessionEnv, runtimeEnv), runtimeEnv)',
    )
    patched = replaceOnce(
      patched,
      '...ngertiinSessionHomeEnv(userProvidedOptions?.env),',
      '...ngertiinDesktopClaudeEnv(ngertiinSessionHomeEnv(userProvidedOptions?.env)),',
    )
  }
  if (provider === 'codex') {
    patched = replaceOnce(
      patched,
      'async handleElicitation(params) {\n    try {',
      'async handleElicitation(params) {\n    try {\n      await ngertiinAuthorizeComputerUse(params, this.cancellationSignal);',
    )
    // The same per-session desktop as Claude's, at each of Codex's three session handoffs.
    const handoffs = patched.match(CODEX_HANDOFF)?.length ?? 0

    if (handoffs !== 3) throw new Error('Desktop adapter patch anchor moved: Codex MCP servers')
    // The injected server takes the session's HOME from the runtime patch's inlined helper.
    if (!patched.includes('function ngertiinSessionHomeEnv('))
      throw new Error('Desktop adapter patch anchor moved: Codex ngertiinSessionHomeEnv')
    patched = patched.replace(
      CODEX_HANDOFF,
      (_, fallback = '') =>
        `ngertiinBoxDesktopMcpServers(ngertiinBridgeMcpServers(request.mcpServers${fallback}), request._meta?.['ai.ngertiin/codex']?.env, process.env)`,
    )
  }
  const shebang = /^#![^\n]*\n/u.exec(patched)?.[0] ?? ''

  const claudeEnv =
    provider === 'claude-code'
      ? `import { constants as ngertiinDesktopFs, mkdirSync as ngertiinDesktopMkdir, writeFileSync as ngertiinDesktopWrite } from 'node:fs';\nimport { join as ngertiinDesktopJoin } from 'node:path';\n${ngertiinDesktopClaudeEnv.toString()}\n${ngertiinBoxDesktopMcpServers.toString()}\n`
      : ''

  const computerUse =
    provider === 'codex'
      ? `${ngertiinAuthorizeComputerUse.toString()}\n${ngertiinBoxDesktopMcpServers.toString()}\n`
      : ''

  return `${shebang}${computerUse}${claudeEnv}${ngertiinLocalSyncSkills.toString()}\n${patched.slice(shebang.length)}`
}
