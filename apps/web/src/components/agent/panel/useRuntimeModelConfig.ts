import { useEffect, useState } from 'react'

import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { api } from '../../../api'
import { t } from '../../../i18n/index.ts'
import { usesWorkspaceClient } from '../../../workspace-client'
import { refreshWorkspaceRuntimeModels } from '../../../workspace-machines'

import { refreshLocalModels } from './refreshLocalModels'

import type { ModelControl } from './ModelSelector'
import type { SessionConfigPick, SessionConfigState } from '../../../api/session-config-types'

type Result = { key: string; scope: string; data?: SessionConfigState; error?: string }

/** Model settings for a conversation that has no session yet, read from the
 *  runtime itself. Picks stay with the caller and go out with the first
 *  message; the server keeps only those the runtime offers. */
export function useRuntimeModelConfig(
  teamId: string | undefined,
  runtimeId: string | undefined,
  pick: SessionConfigPick,
  onPick: (pick: SessionConfigPick) => void,
  providerConnectionId?: string,
  online = true,
  accountRevision?: string,
): ModelControl {
  const [open, setOpen] = useState(false)
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<Result>()
  const { model, effort, fast } = pick
  const userId = useCurrentUser()?.id
  const scope = JSON.stringify([userId, teamId, runtimeId, providerConnectionId, accountRevision])
  // A reconnect can refresh model availability without changing the runtime or the saved pick.
  const key = JSON.stringify([scope, model, effort, fast, revision, online])

  useEffect(() => {
    if (!teamId || !runtimeId) return
    let cancelled = false

    api
      .atlasGetRuntimeModelConfig(teamId, runtimeId, { model, effort, fast }, providerConnectionId)
      .then(
        (data) => {
          if (!cancelled) setResult({ key, scope, data })
        },
        () => {
          // Unreachable reads as offline, like a conversation's agent would.
          if (!cancelled)
            setResult({
              key,
              scope,
              data: { status: 'offline', options: [] },
              error: t('Could not load models. Check the runtime connection and retry.'),
            })
        },
      )

    return () => {
      cancelled = true
    }
  }, [teamId, runtimeId, providerConnectionId, model, effort, fast, key, scope])

  const shown = result?.scope === scope ? result : undefined
  const pending = shown?.key !== key

  return {
    // The last list stays visible while a refresh or a pick is in flight.
    data: shown?.data,
    loading: !shown,
    slow: false,
    saving: Boolean(shown) && pending,
    error: pending ? undefined : shown?.error,
    queued: undefined,
    open,
    setOpen: (next: boolean) => {
      setOpen(next)
      if (!next) return
      setRevision((previous) => previous + 1)
      refreshLocalModels(
        usesWorkspaceClient
          ? () => refreshWorkspaceRuntimeModels(teamId, runtimeId)
          : api.localRuntimeRefreshModels,
        () => setRevision((previous) => previous + 1),
      )
    },
    select: ({ configId, value }) => onPick({ ...pick, [configId]: value }),
    refresh: () => setRevision((previous) => previous + 1),
  }
}
