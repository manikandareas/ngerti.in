import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { locale } from '../../i18n'
import { workspaceDesktopBridge } from '../../workspace-oauth'
import { request, workspaceDocumentSignal } from '../../workspace-request'

import { Context, empty, unsupported } from './access'

import type { WebsiteAccess, RequestList, Answer } from './access'
import type { WebsiteDevice, WebsiteEntry } from '../../workspace-oauth'
import type { ReactNode } from 'react'

type Owner = { userId: string; teamId: string; active: boolean }
const idle: WebsiteDevice = { state: 'idle' }

type Session = {
  owner: Owner
  abort: AbortController
  nativeBusy: boolean
  connected: boolean
  sequence: number
  enabled?: boolean
  unsupported: boolean
  pending: boolean
}

function useWebsiteDevice(owner: Owner) {
  const sessionRef = useRef<Session | null>(null)
  const { teamId, userId } = owner
  const [host, setHost] = useState<{ owner: Owner; device: WebsiteDevice }>()
  const initial = workspaceDesktopBridge()?.websiteCredentials ? idle : unsupported
  const device = host?.owner === owner ? host.device : initial
  const invoke = useCallback(
    async (
      action: 'check' | 'connect' | 'heartbeat',
      entry?: WebsiteEntry,
    ): Promise<WebsiteDevice> => {
      const scope = sessionRef.current

      if (scope?.owner !== owner) return unsupported
      const bridge = workspaceDesktopBridge()

      if (!bridge?.websiteCredentials) return unsupported
      // Older hosts treat every invocation as permission to open Keychain.
      if (action !== 'check' && !bridge.websiteHeartbeat) return unsupported
      if (scope.nativeBusy) return { state: 'busy' } as const
      scope.nativeBusy = true
      try {
        const result = await bridge.websiteCredentials(
          { teamId, userId, indonesian: locale === 'id', action, entry },
          AbortSignal.any([scope.abort.signal, workspaceDocumentSignal()]),
        )

        if (sessionRef.current === scope && !['cancelled', 'busy'].includes(result.state)) {
          scope.unsupported = result.state === 'unsupported'
          if (result.state === 'ready') scope.connected = true
          if (['idle', 'locked', 'unsupported'].includes(result.state)) scope.connected = false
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

        if (sessionRef.current === scope) setHost({ owner, device: unavailable })

        return unavailable
      } finally {
        scope.nativeBusy = false
      }
    },
    [owner, teamId, userId],
  )

  return { device, invoke, sessionRef }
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
  const [list, setList] = useState<{ owner: Owner; requests: WebsiteAccess[] }>()
  const { device, invoke, sessionRef } = useWebsiteDevice(owner)
  const requests = list?.owner === owner ? list.requests : empty
  const route = `/teams/${teamId}/credential-access`

  const refresh = useCallback(async () => {
    const scope = sessionRef.current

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
  }, [owner, route, sessionRef])

  const sync = useCallback(async () => {
    if (!sessionRef.current?.unsupported) await invoke('check')
    await refresh()
  }, [invoke, refresh, sessionRef])
  const save = useCallback(
    async (entry: WebsiteEntry) => {
      const result = await invoke('check', entry)

      if (result.saved) await refresh()

      return result
    },
    [invoke, refresh],
  )
  const answer = useCallback(
    async (row: WebsiteAccess, choice: Answer) => {
      const scope = sessionRef.current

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
        if (choice.action === 'approve' && row.deviceId === device.deviceId) void sync()
      } finally {
        await refresh()
      }
    },
    [route, owner, sync, refresh, device.deviceId, sessionRef],
  )

  useEffect(() => {
    if (!owner.active) return
    const scope: Session = {
      owner,
      abort: new AbortController(),
      nativeBusy: false,
      connected: false,
      sequence: 0,
      unsupported: !workspaceDesktopBridge()?.websiteCredentials,
      pending: false,
    }

    sessionRef.current = scope
    const focus = () => void refresh()
    const initial = window.setTimeout(() => {
      void refresh().then(async () => {
        // Only a provisioned report adapter needs a device on startup.
        if (scope.abort.signal.aborted || !scope.enabled || scope.unsupported) return
        if ((await invoke('connect')).state === 'ready') await refresh()
      })
    }, 0)
    const timer = window.setInterval(() => {
      if (scope.enabled !== false && document.visibilityState === 'visible') void refresh()
    }, 5000)
    const heartbeat = window.setInterval(() => {
      if (scope.connected) void invoke('heartbeat')
      if (
        scope.enabled &&
        (scope.connected || scope.pending) &&
        document.visibilityState !== 'visible'
      )
        void refresh()
    }, 15_000)

    window.addEventListener('focus', focus)

    return () => {
      sessionRef.current = null
      scope.abort.abort()
      window.clearTimeout(initial)
      window.clearInterval(timer)
      window.clearInterval(heartbeat)
      window.removeEventListener('focus', focus)
    }
  }, [owner, refresh, invoke, sessionRef])
  const value = useMemo(
    () => ({ userId, teamId, device, requests, refresh, sync, save, answer }),
    [userId, teamId, device, requests, refresh, sync, save, answer],
  )

  return <Context.Provider value={value}>{children}</Context.Provider>
}
