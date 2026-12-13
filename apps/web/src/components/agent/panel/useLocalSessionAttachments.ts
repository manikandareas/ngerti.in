import { useCallback } from 'react'
import { api } from '../../../api'
import { stageLocalSessionAttachment } from '../../../workspace-local-sessions'
import type { ComposerState } from './useComposerState'
import type { LocalAgentSessionInfo, LocalSessionSource } from '../../../api'

export function useLocalSessionAttachments(state: ComposerState, readOnly: boolean) {
  function attachSession(session: LocalAgentSessionInfo) {
    if (readOnly) return
    state.setAttachmentMenuOpen(false)
    const path = stageLocalSessionAttachment(session)

    state.setFilePaths((prev) => Array.from(new Set([...prev, path])))
  }

  const ensureLocalSessions = useCallback(
    (source: LocalSessionSource) => {
      if (state.localSessionsLoading[source]) return
      state.setLocalSessionsLoading((prev) => ({ ...prev, [source]: true }))
      state.setLocalSessionsError((prev) => ({ ...prev, [source]: undefined }))
      api
        .listLocalAgentSessions(source)
        .then((sessions) => {
          state.setLocalSessionsBySource((prev) => ({ ...prev, [source]: sessions }))
        })
        .catch((err: unknown) => {
          state.setLocalSessionsError((prev) => ({
            ...prev,
            [source]: err instanceof Error ? err.message : String(err),
          }))
        })
        .finally(() => {
          state.setLocalSessionsLoading((prev) => ({ ...prev, [source]: false }))
        })
    },
    [state],
  )

  return { attachSession, ensureLocalSessions }
}
