import { skipToken, useQuery } from '@tanstack/react-query'
import Constants from 'expo-constants'

import { useServer } from './use-server'

/** The version of the server's phone routes that this app was written for. */
export const CONTRACT = 1
const HOUR_MS = 60 * 60 * 1000

export type MobileConfig = {
  contract: number
  minimumApp: string
  name: string
  webUrl: string
  features: {
    pairing: boolean
    permissionAnswers: boolean
    push: { ios: boolean; android: boolean }
  }
}

/** What the active server can do. */
export function useServerConfig() {
  const active = useServer()

  return useQuery({
    queryKey: [active?.server.id, 'config'],
    queryFn: active ? () => active.api.get<MobileConfig>('/mobile/config') : skipToken,
    staleTime: HOUR_MS,
  })
}

const parts = (version: string) => version.split('.').map(Number)

export function needsUpdate(
  { contract, minimumApp }: Pick<MobileConfig, 'contract' | 'minimumApp'>,
  version = Constants.expoConfig?.version ?? '0',
): boolean {
  const [mine, least] = [parts(version), parts(minimumApp)]
  const at = least.findIndex((part, i) => part !== (mine[i] ?? 0))

  return contract > CONTRACT || (at >= 0 && least[at] > (mine[at] ?? 0))
}
