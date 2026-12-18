import { useCallback, useEffect, useRef, useState } from 'react'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { request, withQuery } from '../../workspace-request'
import { PERSONAL_CREDENTIALS_CHANGED } from '../settings/personalCredentials'

import type { Catalog, Connection } from './marketplace'
import type { PersonalCredential } from '../../types'

export function useCatalog(
  path: string,
  filter: string,
  category: string,
  page: number,
  attempt: number,
) {
  const url = withQuery(`${path}/catalog`, {
    group: 'apps',
    q: filter,
    category: category || undefined,
    page,
  })
  const [result, setResult] = useState<{ url: string; catalog?: Catalog; error?: string }>()

  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(() => {
      request<Catalog>(url, 'GET', undefined, 90_000, controller.signal)
        .then((catalog) => {
          if (!controller.signal.aborted) setResult({ url, catalog })
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted) setResult({ url, error: parseAtlasError(error).message })
        })
    }, 200)

    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [url, attempt])

  return result?.url === url ? result : undefined
}

type Inventory = { connections: Connection[]; canConnect: boolean; canManageTeam: boolean }
export function useInventory(path: string) {
  const [personal, setPersonal] = useState<PersonalCredential[] | null>(null)
  const [inventory, setInventory] = useState<Inventory>()
  const [error, setError] = useState('')
  const generation = useRef(0)
  const reload = useCallback(async () => {
    const current = ++generation.current
    const [own, catalog] = await Promise.allSettled([
      api.atlasListPersonalCredentials(),
      request<Inventory>(path),
    ])

    if (generation.current !== current) return
    if (own.status === 'fulfilled') setPersonal(own.value)
    if (catalog.status === 'fulfilled') setInventory(catalog.value)
    const failure = [own, catalog].find((item) => item.status === 'rejected')

    setError(failure ? parseAtlasError(failure.reason).message : '')
  }, [path])

  useEffect(() => {
    const update = () => void reload()
    const initial = window.setTimeout(update, 0)

    window.addEventListener('focus', update)
    window.addEventListener(PERSONAL_CREDENTIALS_CHANGED, update)

    return () => {
      window.clearTimeout(initial)
      window.removeEventListener('focus', update)
      window.removeEventListener(PERSONAL_CREDENTIALS_CHANGED, update)
    }
  }, [reload])

  return { personal, inventory, error, setError, reload }
}
