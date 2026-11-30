// On a Linux Box the host sets NGERTIIN_DESKTOP_SESSION (the wrapper's path) and
// NGERTIIN_DESKTOP_POOL; every Claude session then gets a `ngertiin-desktop` MCP server
// that serves it on its own desktop. Not `computer-use`: Claude Code reserves that
// name for its own server and silently drops a configured one. The function body is injected into the
// adapter, so it must stand alone (adapter-patches.mjs).
export function ngertiinBoxDesktopMcpServers(servers, sessionEnv, env = process.env) {
  const sessionId = sessionEnv?.NGERTIIN_SESSION_ID
  const wrapper = env.NGERTIIN_DESKTOP_SESSION
  const pool = env.NGERTIIN_DESKTOP_POOL

  if (!sessionId || !wrapper || !pool || !Array.isArray(servers)) return servers
  if (servers.some((server) => server?.name === 'ngertiin-desktop')) return servers

  return [
    ...servers,
    {
      name: 'ngertiin-desktop',
      command: process.execPath,
      args: [wrapper, 'serve'],
      env: [
        { name: 'NGERTIIN_SESSION_ID', value: sessionId },
        { name: 'NGERTIIN_DESKTOP_POOL', value: pool },
        { name: 'NGERTIIN_DESKTOP_POOL_SIZE', value: env.NGERTIIN_DESKTOP_POOL_SIZE ?? '' },
        { name: 'HOME', value: ngertiinSessionHomeEnv(sessionEnv, env).HOME },
        { name: 'PATH', value: env.PATH ?? '/usr/local/bin:/usr/bin:/bin' },
        { name: 'ELECTRON_RUN_AS_NODE', value: '1' },
      ],
    },
  ]
}
