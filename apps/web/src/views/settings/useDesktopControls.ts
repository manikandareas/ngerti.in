import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { workspaceDesktopBridge } from '../../workspace-oauth'

import type { useDesktopRuntimeStatus } from '../../hooks/useThisComputer'

export function useDesktopControls(
  host: ReturnType<typeof useDesktopRuntimeStatus>,
  enabled: boolean,
  userId?: string,
  teamId?: string,
) {
  const bridge = workspaceDesktopBridge()
  const [liveCuaActive, setLiveCuaActive] = useState(false)

  useEffect(() => {
    const onLease = (event: Event) => {
      const detail = (event as CustomEvent<{ active?: boolean } | null>).detail

      setLiveCuaActive(detail?.active === true)
    }

    window.addEventListener('ngertiin:cua-lease', onLease)

    return () => window.removeEventListener('ngertiin:cua-lease', onLease)
  }, [])

  const panicMutation = useMutation({
    // A local stop must never wait for a network reconnection.
    networkMode: 'always',
    mutationFn: async () => {
      if (bridge?.panicStopCua) await bridge.panicStopCua()
      else if (bridge?.localRuntime) await bridge.localRuntime({ action: 'panic_stop' })
      else throw new Error('This desktop cannot stop remote control.')
    },
    onSuccess: () => {
      void host.refetch()
      toast.info(t('Stop requested. Waiting for this computer to confirm.'))
    },
    onError: (error) => toast.apiError(t('Could not stop remote control.'), error),
  })

  const controls = useQuery({
    networkMode: 'always',
    queryKey: ['desktop-controls', userId, teamId, host.data?.mode, host.data?.deviceId],
    enabled: enabled && Boolean(bridge?.controlStatus),
    queryFn: async () => (await bridge?.controlStatus?.()) ?? null,
    refetchInterval: 15_000,
    retry: false,
  })
  const bind = useMutation({
    networkMode: 'always',
    mutationFn: async () => bridge?.controlStatus?.(true),
    onSuccess: (result) => {
      if (!result?.shortcut) toast.info(t('Control stays off until a shortcut works.'))
    },
    onSettled: () => void controls.refetch(),
    onError: () => toast.error(t('Could not register the stop shortcut.')),
  })

  return {
    cuaActive: liveCuaActive || host.data?.cuaLeaseActive === true,
    panicMutation,
    controls,
    bind,
  }
}
