import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { locale } from '../../i18n'
import { workspaceDesktopBridge } from '../../workspace-oauth'
import { request, workspaceDocumentSignal } from '../../workspace-request'

import { Context, empty, unsupported } from './access'

import type { WebsiteAccess, RequestList, Answer } from './access'
import type { WebsiteDevice, WebsiteEntry } from '../../workspace-oauth'
import type { ReactNode } from 'react'

type Owner = { userId: string; teamId: string; active: boolean }
type Session = {
  owner: Owner
  abort: AbortController
  nativeBusy: boolean
  sequence: number
  enabled: boolean
  unsupported: boolean
  pending: boolean
}

// A separate, in-memory owner projection. No personal requests are attached to
// conversation records, query caches, local storage, or notification payloads.
export function WebsiteAccessProvider({
  teamId,
  userId,
  active,
  children,
}: {
  teamId: string
  userId: string
  active: boolean
  children: ReactNode
}) {
  const owner = useMemo(() => ({ userId, teamId, active }), [userId, teamId, active])
  const current = useRef<Session | null>(null)
  const [list, setList] = useState<{ owner: Owner; requests: WebsiteAccess[] }>()
  const [host, setHost] = useState<{ owner: Owner; device: WebsiteDevice }>()
  const device = host?.owner === owner ? host.device : unsupported
  const requests = list?.owner === owner ? list.requests : empty
  const route = `/teams/${teamId}/credential-access`

  const refresh = useCallback(async () => {
    const scope = current.current

    if (scope?.owner !== owner) return
    const ticket = ++scope.sequence

    try {
      const result = await request<RequestList>(route, 'GET', undefined, 12_000, scope.abort.signal)

      if (scope.abort.signal.aborted || ticket !== scope.sequence) return
      scope.enabled = result.enabled
      scope.pending = result.requests.length > 0
      setList((prev) =>
        prev?.owner === owner && JSON.stringify(prev.requests) === JSON.stringify(result.requests)
          ? prev
          : { owner, requests: result.requests },
      )
    } catch {
      if (!scope.abort.signal.aborted && ticket === scope.sequence) setList(undefined)
    }
  }, [owner, route])

  const invoke = useCallback(
    async (entry?: WebsiteEntry): Promise<WebsiteDevice> => {
      const scope = current.current

      if (scope?.owner !== owner) return unsupported
      const bridge = workspaceDesktopBridge()

      if (!bridge?.websiteCredentials || scope.abort.signal.aborted) return unsupported
      if (scope.nativeBusy) return { state: 'busy' } as const
      scope.nativeBusy = true
      try {
        const result = await bridge.websiteCredentials(
          { teamId, userId, indonesian: locale === 'id', entry },
          AbortSignal.any([scope.abort.signal, workspaceDocumentSignal()]),
        )

        if (
          !scope.abort.signal.aborted &&
          result.state !== 'cancelled' &&
          result.state !== 'busy'
        ) {
          scope.unsupported = result.state === 'unsupported'
          setHost((prev) =>
            prev?.owner === owner &&
            prev.device.state === result.state &&
            prev.device.deviceId === result.deviceId &&
            prev.device.protectedUrl === result.protectedUrl
              ? prev
              : { owner, device: result },
          )
        }

        return result
      } catch {
        const unavailable: WebsiteDevice = { state: 'unavailable' }

        if (!scope.abort.signal.aborted) setHost({ owner, device: unavailable })

        return unavailable
      } finally {
        scope.nativeBusy = false
      }
    },
    [owner, teamId, userId],
  )

  const sync = useCallback(async () => {
    if (!current.current?.unsupported) await invoke()
    await refresh()
  }, [invoke, refresh])
  const save = useCallback(
    async (entry: WebsiteEntry) => {
      const result = await invoke(entry)

      if (result.saved) await refresh()

      return result
    },
    [invoke, refresh],
  )
  const answer = useCallback(
    async (row: WebsiteAccess, choice: Answer) => {
      const scope = current.current

      if (scope?.owner !== owner) return
      const body =
        choice.action === 'approve'
          ? {
              revision: row.revision,
              credentialId: choice.account.id,
              credentialRevision: choice.account.revision,
              version: choice.account.version,
            }
          : { revision: row.revision }

      try {
        await request(
          `${route}/${row.id}/${choice.action}`,
          'POST',
          body,
          15_000,
          scope.abort.signal,
        )
        if (choice.action === 'approve') void sync()
      } finally {
        await refresh()
      }
    },
    [route, owner, sync, refresh],
  )

  useEffect(() => {
    if (!owner.active) return
    const scope: Session = {
      owner,
      abort: new AbortController(),
      nativeBusy: false,
      sequence: 0,
      enabled: true,
      unsupported: !workspaceDesktopBridge()?.websiteCredentials,
      pending: false,
    }

    current.current = scope
    const focus = () => void sync()
    const initial = window.setTimeout(() => {
      void refresh()
      if (!scope.unsupported)
        void invoke().then(() => {
          if (!scope.abort.signal.aborted && scope.enabled) void refresh()
        })
    }, 0)
    const timer = window.setInterval(() => {
      if (scope.enabled && document.visibilityState === 'visible') void refresh()
    }, 5000)
    const heartbeat = window.setInterval(() => {
      if (!scope.unsupported) void sync()
      else if (scope.enabled && scope.pending && document.visibilityState !== 'visible')
        void refresh()
    }, 15_000)

    window.addEventListener('focus', focus)

    return () => {
      current.current = null
      scope.abort.abort()
      window.clearTimeout(initial)
      window.clearInterval(timer)
      window.clearInterval(heartbeat)
      window.removeEventListener('focus', focus)
    }
  }, [owner, refresh, sync, invoke])
  const value = useMemo(
    () => ({ userId, teamId, device, requests, refresh, sync, save, answer }),
    [userId, teamId, device, requests, refresh, sync, save, answer],
  )

  return <Context.Provider value={value}>{children}</Context.Provider>
}
