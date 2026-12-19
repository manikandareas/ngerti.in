import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { api } from '../../api.ts'
import { t } from '../../i18n/index.ts'
import { refreshInputRequests } from '../../lib/inputRequestRefresh.ts'
import { queryClient } from '../../lib/query/client.ts'
import { queryKeys } from '../../lib/query/keys.ts'
import { EMPTY_CREDENTIAL_OPTIONS } from '../agent/panel/constants.ts'
import { storedConversationCredentialAccess } from '../agent/panel/conversationCredentialAccess.ts'
import {
  normalizeCredentialAccess,
  normalizeCredentialOptions,
} from '../agent/panel/credentialAccess.ts'
import { toast } from '../ui/toast.ts'

import { listedConversation } from './channelShared.ts'

import type { AgentCredentialOptions, AgentCredentialSelection } from '../../api.ts'
import type { CredentialSelectorControl } from '../agent/panel/credentialSections'

type Held<T> = { botId: string; value: T }

const OPTIONS_REFRESH_COOLDOWN_MS = 15_000

/**
 * The credential picker of a Bot's chat: the Bot's own conversation selection,
 * since the Bot's turns run there. Absent until a Bot its viewer owns is known.
 * `unset` while the Bot has never been given a selection, so it runs with none.
 */
export function useBotCredentials(
  teamId: string,
  botId: string | undefined,
): (CredentialSelectorControl & { unset: boolean }) | undefined {
  // Both start from what is already known, so the picker is there from the first frame:
  // the team's options as any chat last loaded them, the selection as the sidebar listed it.
  const [options, setOptions] = useState<AgentCredentialOptions>(
    () =>
      queryClient.getQueryData<AgentCredentialOptions>(queryKeys.credentialOptions(teamId)) ??
      EMPTY_CREDENTIAL_OPTIONS,
  )
  // The stored selection and an unsaved change, each kept with the Bot it is for.
  // null is the Bot's own answer that it has none; the sidebar's copy never says so.
  const [stored, setStored] = useState<
    Held<Partial<AgentCredentialSelection> | null | undefined> | undefined
  >(() => {
    const listed = listedConversation(teamId, botId)

    return botId && listed ? { botId, value: listed.credentialAccess } : undefined
  })
  const optionsJsonRef = useRef<string | null>(null)
  const lastLoadedAtRef = useRef(0)
  const inFlightRef = useRef<Promise<void> | null>(null)
  const keepOptions = useCallback(
    (loaded: AgentCredentialOptions) => {
      const next = normalizeCredentialOptions(loaded)
      const encoded = JSON.stringify(next)

      queryClient.setQueryData(queryKeys.credentialOptions(teamId), next)
      lastLoadedAtRef.current = Date.now()
      if (encoded === optionsJsonRef.current) return
      optionsJsonRef.current = encoded
      setOptions(next)
    },
    [teamId],
  )
  const [draft, setDraft] = useState<Held<AgentCredentialSelection>>()
  const [saving, setSaving] = useState(false)
  // Only the latest change's answer is kept when toggles overlap.
  const latest = useRef(0)

  const loadOptions = useCallback(async () => {
    if (inFlightRef.current) return inFlightRef.current
    const run = (async () => {
      try {
        keepOptions(await api.agentGetCredentialOptions(teamId))
      } catch (err) {
        console.warn('[bot-chat] failed to load credential options', err)
      } finally {
        inFlightRef.current = null
      }
    })()

    inFlightRef.current = run

    return run
  }, [teamId, keepOptions])

  useEffect(() => {
    if (!botId) return
    let alive = true

    Promise.all([
      api.agentGetCredentialOptions(teamId),
      api.agentGetConversation(botId, teamId, { tail: 1, runtimeState: 'omit' }),
    ])
      .then(([loaded, detail]) => {
        if (!alive) return
        keepOptions(loaded)
        setStored({ botId, value: detail.credentialAccess ?? null })
      })
      .catch((err: unknown) => console.warn('[bot-chat] failed to load credentials', err))

    return () => {
      alive = false
    }
  }, [teamId, botId, keepOptions])

  // Refresh quietly in the background without toggling state on frame 1 of the
  // menu's open animation (which otherwise re-renders the entire ChannelPane).
  const onOpen = useCallback(() => {
    if (Date.now() - lastLoadedAtRef.current < OPTIONS_REFRESH_COOLDOWN_MS) return
    void loadOptions()
  }, [loadOptions])

  const onChange = useCallback(
    (next: AgentCredentialSelection) => {
      if (!botId) return
      const request = ++latest.current

      setDraft({ botId, value: next })
      setSaving(true)
      api
        .agentUpdateConversationCredentials({ sessionId: botId, teamId, credentialAccess: next })
        .then((result) => {
          if (latest.current !== request) return
          keepOptions(result.options)
          setStored({ botId, value: normalizeCredentialAccess(result.credentialAccess) })
          setDraft(undefined)
          // Selecting a credential a question asked for answers it on the server.
          refreshInputRequests()
        })
        .catch((err: unknown) => {
          if (latest.current !== request) return
          setDraft(undefined)
          toast.apiError(t('Failed to update credentials'), err)
        })
        .finally(() => {
          if (latest.current === request) setSaving(false)
        })
    },
    [botId, teamId, keepOptions],
  )

  const value = useMemo(
    () =>
      !botId || stored?.botId !== botId
        ? undefined
        : draft?.botId === botId
          ? draft.value
          : storedConversationCredentialAccess(stored.value, options),
    [botId, stored, draft, options],
  )
  const unset = stored?.botId === botId && stored?.value === null

  return useMemo(() => {
    if (!botId || !value) return undefined

    return {
      options,
      value,
      unset,
      saving,
      onOpen,
      onChange,
    }
  }, [botId, options, value, unset, saving, onOpen, onChange])
}
