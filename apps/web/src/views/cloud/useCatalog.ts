import { useCallback, useEffect, useRef, useState } from 'react'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { request, withQuery } from '../../workspace-request'

import type { Catalog, Connection } from './marketplace'
import type { SkillScope } from '../../api'

export function useCatalog(
  path: string,
  filter: string,
  category: string,
  page: number,
  attempt: number,
  enabled: boolean,
) {
  const url = withQuery(`${path}/catalog`, {
    group: 'apps',
    q: filter,
    category: category || undefined,
    page,
  })

  // Keep the previous list in memory while its detail is open, so Back
  // can restore the scroll position immediately while the API revalidates it.
  type Result = { url: string; catalog?: Catalog; error?: string }
  const [recent, setRecent] = useState<Result[]>([])

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    const save = (result: Result) => {
      if (controller.signal.aborted) return
      setRecent((old) => [result, ...old.filter((entry) => entry.url !== url).slice(0, 3)])
    }
    const timer = setTimeout(() => {
      request<Catalog>(url, 'GET', undefined, 90_000, controller.signal)
        .then((catalog) => {
          save({ url, catalog })
        })
        .catch((error: unknown) => {
          save({ url, error: parseAtlasError(error).message })
        })
    }, 200)

    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [url, attempt, enabled])

  return enabled ? recent.find((entry) => entry.url === url) : undefined
}

type Inventory = { connections: Connection[]; canConnect: boolean; canManageTeam: boolean }
export function useInventory(path: string, refreshKey: number) {
  const [inventory, setInventory] = useState<Inventory>()
  const [error, setError] = useState('')
  const generation = useRef(0)
  const reload = useCallback(async () => {
    const current = ++generation.current

    try {
      const next = await request<Inventory>(path)

      if (generation.current !== current) return
      setInventory(next)
      setError('')
    } catch (err) {
      if (generation.current === current) setError(parseAtlasError(err).message)
    }
  }, [path])

  useEffect(() => {
    const update = () => void reload()
    const initial = window.setTimeout(update, 0)

    window.addEventListener('focus', update)

    return () => {
      window.clearTimeout(initial)
      window.removeEventListener('focus', update)
    }
  }, [reload, refreshKey])

  return { inventory, error, setError, reload }
}

export function useInstalledSkills(teamId: string, enabled: boolean, refreshKey: number) {
  const [installed, setInstalled] = useState<Partial<Record<SkillScope, Set<string>>>>({})
  const [revision, setRevision] = useState(0)
  const [errors, setErrors] = useState<Partial<Record<SkillScope, string>>>({})

  useEffect(() => {
    if (!enabled) return
    let live = true

    for (const scope of ['personal', 'team'] as const) {
      void api
        .teamSkillsGetManifest(teamId, scope)
        .then((manifest) => {
          if (!live) return
          const names = new Set(manifest.skills.map((entry) => entry.name))

          setInstalled((old) => ({ ...old, [scope]: names }))
          setErrors((old) => ({ ...old, [scope]: undefined }))
        })
        .catch((cause: unknown) => {
          if (live) setErrors((old) => ({ ...old, [scope]: parseAtlasError(cause).message }))
        })
    }

    return () => {
      live = false
    }
  }, [teamId, enabled, revision, refreshKey])

  const reload = () => setRevision((n) => n + 1)
  const markInstalled = (scope: SkillScope, slug: string) => {
    setInstalled((old) => ({ ...old, [scope]: new Set(old[scope]).add(slug) }))
    reload()
  }

  return { installed, errors, reload, markInstalled }
}
