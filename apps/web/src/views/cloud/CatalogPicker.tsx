import { useEffect, useState } from 'react'
import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { request, withQuery } from '../../workspace-request'

import type { Connection } from './composio-catalog'
import { button, Logo } from './ConnectorLogo'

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
type Catalog = {
  enabled: boolean
  items: Toolkit[]
  categories: Category[]
  total: number
  canManageTeam?: boolean
  canConnect?: boolean
}

export function CatalogPicker({
  path,
  filter,
  category,
  setCategory,
  busy,
  scope,
  perform,
}: {
  path: string
  filter: string
  category: string
  setCategory: (category: string) => void
  busy: boolean
  scope: Connection['scope']
  perform: (action: () => Promise<unknown>) => Promise<void>
}) {
  const [page, setPage] = useState(0)
  const url = withQuery(path + '/catalog', { q: filter, category: category || undefined, page })
  const [result, setResult] = useState<{ url: string; catalog?: Catalog; error?: string }>()
  const loading = result?.url !== url
  const catalog = result?.catalog

  useEffect(() => {
    let active = true
    const timer = setTimeout(() => {
      request<Catalog>(url, 'GET', undefined, 90_000)
        .then((catalog) => {
          if (active) setResult({ url, catalog })
        })
        .catch((error) => {
          if (active) setResult({ url, error: parseAtlasError(error).message })
        })
    }, 200)

    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [url])

  return (
    <>
      {!loading && result?.error && (
        <p role="alert" className="text-xs text-warning">
          {result.error}
        </p>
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
              onChange={(e) => {
                setCategory(e.target.value)
                setPage(0)
              }}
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
                  disabled={busy || loading || catalog?.canConnect === false}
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
    </>
  )
}
