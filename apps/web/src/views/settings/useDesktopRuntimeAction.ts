import { useMutation, useQueryClient } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { desktopRuntimeKey } from '../../hooks/useThisComputer'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { refreshRuntimeLists } from '../../lib/query/runtime'
import { workspaceDesktopBridge } from '../../workspace-oauth'

import type { DesktopRuntimeCommand } from '../../workspace-oauth'

export function useDesktopRuntimeAction(userId?: string, teamId?: string) {
  const client = useQueryClient()
  const hostKey = desktopRuntimeKey(userId)
  const localRuntime = workspaceDesktopBridge()?.localRuntime

  return useMutation({
    // Send the command once to the local gateway. Only it can verify the
    // current session, decline a start or stop a bound runtime offline.
    networkMode: 'always',
    mutationFn: (command: DesktopRuntimeCommand) =>
      localRuntime?.(command) ?? Promise.resolve(null),
    onMutate: () => client.cancelQueries({ queryKey: hostKey }),
    onSuccess: (state) => {
      if (!state) return
      client.setQueryData(hostKey, state)
      if (teamId) void client.invalidateQueries({ queryKey: queryKeys.teamComputers(teamId) })
      void refreshRuntimeLists(client)
    },
    onError: (error) => toast.apiError(t('The local runtime action could not finish.'), error),
  })
}
