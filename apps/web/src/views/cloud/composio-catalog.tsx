import { useEffect, useState } from 'react'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { request, withQuery } from '../../workspace-request'

type Category = { id: string; name: string }
type Toolkit = {
  slug: string
  name: string
  description: string
  logo: string
  categories: Category[]
  toolsCount: number
  managed: boolean
  noAuth: boolean
  authSchemes?: string[]
}
type Connection = {
  id: string
  toolkit: string
  label: string
  logo: string
  scope: 'personal' | 'team'
  status: 'pending' | 'active'
  canManage?: boolean
  direct?: boolean
}
type Catalog = {
  enabled: boolean
  items: Toolkit[]
  categories: Category[]
  total: number
  canManageTeam?: boolean
  canConnect?: boolean
}
const button =
  'rounded-lg border border-line-control px-2.5 py-1.5 text-xs text-main hover:bg-state-hover disabled:opacity-50'

function Logo({ src, name }: { src: string; name: string }) {
  return (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line-control bg-surface">
      {src ? (
        <img src={src} alt="" loading="lazy" className="size-6 object-contain" />
      ) : (
        name.slice(0, 1)
      )}
    </span>
  )
}

export function ComposioCatalog({
  teamId,
  filter,
}: {
  teamId: string
  filter: string
}) {
  const path = '/teams/' + teamId + '/composio-connectors'
  const [catalog, setCatalog] = useState<Catalog>()
  const [connections, setConnections] = useState<Connection[]>([])
  const [category, setCategory] = useState('')
  const [page, setPage] = useState(0)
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
  const [loading, setLoading] = useState(true)

  async function reload() {
    setConnections((await request<{ connections: Connection[] }>(path)).connections)
  }

  useEffect(() => {
    let active = true

    request<{ connections: Connection[]; canConnect: boolean; canManageTeam: boolean }>(path)
      .then((r) => {
        if (active) { setConnections(r.connections); setCanConnect(r.canConnect); setCanManageTeam(r.canManageTeam) }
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

  useEffect(() => {
    setPage(0)
  }, [filter, category, path])
  useEffect(() => {
    let active = true

    setLoading(true)
    const timer = setTimeout(() => {
      request<Catalog>(
        withQuery(path + '/catalog', { q: filter, category: category || undefined, page }),
        'GET',
        undefined,
        90_000,
      )
        .then((r) => {
          if (active) {
            setCatalog(r)
            setError('')
          }
        })
        .catch((e) => {
          if (active) setError(parseAtlasError(e).message)
        })
        .finally(() => {
          if (active) setLoading(false)
        })
    }, 200)

    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [path, filter, category, page])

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
                {row.status === 'active' ? 'Connected' : 'Awaiting authorization'}{row.direct ? ' · Custom MCP' : ''}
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
              <button
                className={button}
                disabled={busy}
                onClick={() => {
                  if (window.confirm('Disconnect ' + row.label + '?'))
                    void perform(() => request(path + '/' + row.id, 'DELETE'))
                }}
              >
                Disconnect
              </button>
            )}
          </div>
        ))}
      {canConnect && (
        <div>
          <button className={button} onClick={() => { setCustom((value) => !value); setApiKey('') }}>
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
                Remote HTTPS MCP connects directly through Ngertiin and uses the selected scope. No Composio subscription required.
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
      {catalog?.enabled === false ? (
        <p className="text-xs text-secondary">Composio is not configured.</p>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2">
            <select
              aria-label="Connector category"
              className={button + ' max-w-[65%]'}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">All categories</option>
              {catalog?.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <span className="text-xs text-tertiary">
              {loading ? 'Loading…' : (catalog?.total ?? 0).toLocaleString() + ' apps'}
            </span>
          </div>
          {!loading && catalog?.total === 0 && (
            <p className="py-4 text-center text-xs text-tertiary">
              No apps match the selected filters.
            </p>
          )}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {catalog?.items.map((item) => (
              <div
                key={item.slug}
                className="flex min-w-0 items-center gap-3 rounded-lg p-2 hover:bg-state-hover"
              >
                <Logo src={item.logo} name={item.name} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13.5px] font-medium text-main">{item.name}</div>
                  <div className="truncate text-xs text-secondary" title={item.description}>
                    {item.description || item.categories.map((c) => c.name).join(', ')}
                  </div>
                  <div className="truncate text-[11px] text-tertiary">
                    {item.categories[0]?.name ?? 'Other'} · {item.toolsCount} tools
                  </div>
                </div>
                <button
                  className={button}
                  disabled={busy || catalog?.canConnect === false}
                  onClick={() =>
                    void perform(async () => {
                      const result = await request<{ authorizeUrl?: string }>(path, 'POST', {
                        toolkit: item.slug,
                        scope,
                      })

                      if (result.authorizeUrl) await api.appOpenExternal(result.authorizeUrl)
                    })
                  }
                >
                  Add
                </button>
              </div>
            ))}
          </div>
          {(catalog?.total ?? 0) > 48 && (
            <div className="flex justify-end gap-2">
              <button
                className={button}
                disabled={page === 0 || loading}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </button>
              <span className="self-center text-xs text-tertiary">Page {page + 1}</span>
              <button
                className={button}
                disabled={loading || (page + 1) * 48 >= (catalog?.total ?? 0)}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}
