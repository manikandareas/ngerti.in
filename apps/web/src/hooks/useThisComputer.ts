import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import { workspaceDesktopBridge } from '../workspace-oauth'

import { useCurrentUser } from './useCurrentUser'
import { useLocalRuntimeState } from './useLocalRuntimeState'

import type { ThisComputer } from '../lib/agentName'

/** The host with native CLI controls exposed by the Electron preload. */
export function useCliComputer(): ThisComputer {
  const state = useLocalRuntimeState()
  const userId = state?.userId
  const deviceId = state?.deviceId

  return useMemo(() => (userId && deviceId ? { userId, deviceId } : null), [userId, deviceId])
}

export const desktopDeviceKey = (userId?: string) => ['desktop-local-device', userId] as const
export const desktopRuntimeKey = (userId?: string) => ['desktop-local-runtime', userId] as const

/** One account-scoped native status shared by the app and its Settings views. */
export function useDesktopRuntimeStatus(userId?: string, watch: 'none' | 'registration' | 'running' = 'none') {
  const runtime = workspaceDesktopBridge()?.localRuntime

  return useQuery({
    queryKey: desktopRuntimeKey(userId),
    // Tauri owns this status and the emergency controls even when the OS is offline.
    networkMode: 'always',
    queryFn: () => runtime?.('status') ?? Promise.resolve(null),
    enabled: Boolean(userId && runtime),
    retry: false,
    staleTime: 15_000,
    refetchInterval: ({ state }) => {
      const running = state.data?.phase === 'running'
      const waiting = watch === 'registration' && !state.data?.deviceId

      return running && (watch === 'running' || waiting) ? 3_000 : false
    },
  })
}

export function useDesktopDevice(enabled = true) {
  const desktop = workspaceDesktopBridge()
  const userId = useCurrentUser()?.id
  const host = useDesktopRuntimeStatus(enabled ? userId : undefined)
  const registered = host.data?.deviceId

  const fallback = useQuery({
    queryKey: desktopDeviceKey(userId),
    queryFn: async () => (await desktop?.projectDeviceId?.()) ?? null,
    enabled: enabled && Boolean(userId && desktop?.projectDeviceId) && !host.isLoading && !registered,
    staleTime: 15_000,
    retry: false,
  })

  // Prefer the runtime's registered identity even if an earlier fallback is cached.
  return {
    data: registered ?? fallback.data,
    isLoading: !registered && (host.isLoading || fallback.isLoading),
    isFetching: host.isFetching || fallback.isFetching,
    isError: !registered && fallback.isError,
    refetch: fallback.refetch,
  }
}

/** Locality belongs to the signed-in user and the device, including a Tauri-hosted device. */
export function useThisComputer(): ThisComputer {
  const userId = useCurrentUser()?.id
  const cli = useCliComputer()
  const local = cli?.userId === userId ? cli : null
  const { data: deviceId } = useDesktopDevice(!local)

  return useMemo(
    () => local ?? (userId && deviceId ? { userId, deviceId } : null),
    [local, userId, deviceId],
  )
}

/** This computer's own connection, which knows first why it is down; undefined for others. */
export function useThisComputerConnection(thisComputer: boolean) {
  const connection = useLocalRuntimeState()?.connection

  return thisComputer ? connection : undefined
}
