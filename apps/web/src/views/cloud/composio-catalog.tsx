import { useEffect, useState } from 'react'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { parseAtlasError } from '../../api/errors'
import { request } from '../../workspace-request'

import { button, Logo } from './ConnectorLogo'
import { CatalogPicker } from './CatalogPicker'

export type Connection = {
  id: string
  toolkit: string
  label: string
  logo: string
  scope: 'personal' | 'team'
  status: 'pending' | 'active'
  canManage?: boolean
  direct?: boolean
}

export function ComposioCatalog({ teamId, filter }: { teamId: string; filter: string }) {
  const path = '/teams/' + teamId + '/composio-connectors'
  const [connections, setConnections] = useState<Connection[]>([])
  const [category, setCategory] = useState('')
  const [disconnect, setDisconnect] = useState<Connection | null>(null)
  const [scope, setScope] = useState<Connection['scope']>('personal')
  const [custom, setCustom] = useState(false)
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [auth, setAuth] = useState<'none' | 'api_key'>('none')
  const [apiKey, setApiKey] = useState('')
  const [canConnect, setCanConnect] = useState(false)
  const [canManageTeam, setCanManageTeam] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function reload() {
    setConnections((await request<{ connections: Connection[] }>(path)).connections)
  }

  useEffect(() => {
    let active = true

    request<{ connections: Connection[]; canConnect: boolean; canManageTeam: boolean }>(path)
      .then((r) => {
        if (active) {
          setConnections(r.connections)
          setCanConnect(r.canConnect)
          setCanManageTeam(r.canManageTeam)
        }
      })
      .catch((e) => {
        if (active) setError(parseAtlasError(e).message)
      })

    return () => {
      active = false
    }
  }, [path])

  // Sign-in happens in the browser: coming back to the app picks up the finished connection.
  const awaiting = connections.some((row) => row.status !== 'active')

  useEffect(() => {
    if (!awaiting) return
    const onFocus = () => void reload().catch(() => {})

    window.addEventListener('focus', onFocus)

    return () => window.removeEventListener('focus', onFocus)
  }, [awaiting, path])

  async function perform(action: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try {
      await action()
      await reload()
    } catch (e) {
      setError(parseAtlasError(e).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="space-y-4 border-b border-line-control/55 pb-6 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[13px] font-medium text-main">
          App connectors{' '}
          <span className="ml-1 text-xs font-normal text-tertiary">Powered by Composio</span>
        </h2>
        {canConnect && (
          <label className="flex items-center gap-2 text-xs text-secondary">
            Connect as
            <select
              className={button}
              value={scope}
              onChange={(e) => setScope(e.target.value as Connection['scope'])}
            >
              <option value="personal">Personal</option>
              <option value="team" disabled={!canManageTeam}>
                Team
              </option>
            </select>
          </label>
        )}
      </div>
      {error && (
        <p role="alert" className="text-xs text-warning">
          {error}
        </p>
      )}
      {connections
        .filter((row) => !filter || row.label.toLowerCase().includes(filter.toLowerCase()))
        .map((row) => (
          <div
            key={row.id}
            className="flex items-center gap-3 rounded-lg border border-line-control/60 p-2"
          >
            <Logo src={row.logo} name={row.label} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm text-main">{row.label}</div>
              <div className="text-xs text-secondary">
                {row.scope === 'personal' ? 'Personal' : 'Team'} ·{' '}
                {row.status === 'active' ? 'Connected' : 'Awaiting authorization'}
                {row.direct ? ' · Custom MCP' : ''}
              </div>
            </div>
            {row.canManage !== false && (
              <button
                className={button}
                disabled={busy}
                onClick={() =>
                  void perform(() => request(path + '/' + row.id + '/refresh', 'POST'))
                }
              >
                Check status
              </button>
            )}
            {row.canManage !== false && (
              <button className={button} disabled={busy} onClick={() => setDisconnect(row)}>
                Disconnect
              </button>
            )}
          </div>
        ))}
      {canConnect && (
        <div>
          <button
            className={button}
            onClick={() => {
              setCustom((value) => !value)
              setApiKey('')
            }}
          >
            {custom ? 'Cancel' : 'Add MCP server'}
          </button>
          {custom && (
            <form
              className="mt-3 space-y-2 rounded-lg border border-line-control p-3"
              onSubmit={(e) => {
                e.preventDefault()
                void perform(async () => {
                  await request(
                    path + '/custom',
                    'POST',
                    { name, url, scope, auth, ...(auth === 'api_key' ? { apiKey } : {}) },
                    90_000,
                  )
                  setCustom(false)
                  setApiKey('')
                })
              }}
            >
              <div className="text-xs text-secondary">
                Remote HTTPS MCP connects directly through Ngertiin and uses the selected scope. No
                Composio subscription required.
              </div>
              <input
                required
                aria-label="MCP name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Server name"
                className="w-full rounded-lg border border-line-control bg-surface px-3 py-2 text-sm"
              />
              <input
                required
                type="url"
                aria-label="MCP endpoint"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://example.com/mcp"
                className="w-full rounded-lg border border-line-control bg-surface px-3 py-2 text-sm"
              />
              <select
                aria-label="MCP authentication"
                value={auth}
                onChange={(e) => setAuth(e.target.value as typeof auth)}
                className={button}
              >
                <option value="none">No authentication</option>
                <option value="api_key">Bearer API key</option>
              </select>
              {auth === 'api_key' && (
                <input
                  required
                  type="password"
                  autoComplete="off"
                  aria-label="MCP bearer token"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="API key or bearer token"
                  className="w-full rounded-lg border border-line-control bg-surface px-3 py-2 text-sm"
                />
              )}
              <button className={button} disabled={busy} type="submit">
                Connect MCP
              </button>
            </form>
          )}
        </div>
      )}
      <CatalogPicker
        key={filter}
        path={path}
        filter={filter}
        category={category}
        setCategory={setCategory}
        busy={busy}
        scope={scope}
        perform={perform}
      />
      {disconnect && (
        <ConfirmDialog
          open
          destructive
          title={`Disconnect ${disconnect.label}?`}
          description="This connection will no longer be available to the agents that use it."
          confirmLabel="Disconnect"
          onClose={() => setDisconnect(null)}
          onConfirm={() => perform(() => request(path + '/' + disconnect.id, 'DELETE'))}
        />
      )}
    </section>
  )
}
