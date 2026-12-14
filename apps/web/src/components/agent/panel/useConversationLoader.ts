import { useCallback, useRef } from 'react'
import { runLoadEarlierMessages } from './loadEarlierMessages.ts'
import { runOpenConversation } from './openConversation.ts'
import type { PanelCtx } from './ctx'

export type Acc = Pick<
  PanelCtx,
  | 'credentialAccessRef'
  | 'credentialOptions'
  | 'dispatchTurn'
  | 'history'
  | 'kubeContextRef'
  | 'lastCredentialSyncedRef'
  | 'lastSyncedRef'
  | 'onForkConsumed'
  | 'pendingForkSessionId'
  | 'pendingOpenRef'
  | 'setActiveId'
  | 'setOpeningConversation'
  | 'setTabs'
  | 'tabs'
  | 'tabsRef'
  | 'teamId'
  | 'urlRef'
  | 'uploadingTabsRef'
>

export function useConversationLoader(acc: Acc) {
  const {
    credentialAccessRef,
    credentialOptions,
    dispatchTurn,
    history,
    kubeContextRef,
    lastCredentialSyncedRef,
    lastSyncedRef,
    onForkConsumed,
    pendingForkSessionId,
    pendingOpenRef,
    setActiveId,
    setOpeningConversation,
    setTabs,
    tabs,
    tabsRef,
    teamId,
    urlRef,
    uploadingTabsRef,
  } = acc

  // A newer open or fork invalidates slower responses.
  const openGenerationRef = useRef(0)

  /** Release the in-flight marker, unless a newer open already claimed it. */
  const clearPendingOpen = useCallback((sessionId: string) => {
    if (pendingOpenRef.current === sessionId) pendingOpenRef.current = null
  }, [])

  // Only an audit-forced read-only state may be restored to writable.
  const setTabAuditReadOnly = useCallback((sessionId: string, next: boolean) => {
    const target = tabsRef.current.find((t) => t.sessionId === sessionId)

    if (!target) return
    if (next && !target.readOnly) {
      // The in-place flip is itself an "open": a slower in-flight open must
      // not land a writable tab over it.
      openGenerationRef.current += 1
      setTabs((prev) =>
        prev.map((t) =>
          t.id === target.id ? { ...t, readOnly: true, auditForcedReadOnly: true } : t,
        ),
      )
    } else if (!next && target.auditForcedReadOnly) {
      setTabs((prev) =>
        prev.map((t) =>
          t.id === target.id ? { ...t, readOnly: false, auditForcedReadOnly: undefined } : t,
        ),
      )
    }
  }, [])
  const openConversation = useCallback(
    (sessionId: string, titleHint?: string, opts?: { forceReadOnly?: boolean }) =>
      runOpenConversation(
        {
          tabsRef,
          openGenerationRef,
          clearPendingOpen,
          setOpeningConversation,
          setTabAuditReadOnly,
          setActiveId,
          pendingOpenRef,
          history,
          teamId,
          credentialOptions,
          lastSyncedRef,
          credentialAccessRef,
          lastCredentialSyncedRef,
          setTabs,
          urlRef,
          kubeContextRef,
          uploadingTabsRef,
        },
        sessionId,
        titleHint,
        opts,
      ),
    [
      tabsRef,
      clearPendingOpen,
      setOpeningConversation,
      setTabAuditReadOnly,
      setActiveId,
      pendingOpenRef,
      history,
      teamId,
      credentialOptions,
      lastSyncedRef,
      credentialAccessRef,
      lastCredentialSyncedRef,
      setTabs,
      urlRef,
      kubeContextRef,
    ],
  )

  const loadEarlierMessages = useCallback(
    (tabId: string) => runLoadEarlierMessages({ setTabs, tabsRef, teamId }, tabId),
    [teamId],
  )
  return {
    credentialAccessRef,
    credentialOptions,
    dispatchTurn,
    lastCredentialSyncedRef,
    onForkConsumed,
    pendingForkSessionId,
    setActiveId,
    setOpeningConversation,
    setTabs,
    tabs,
    teamId,
    openGenerationRef,
    clearPendingOpen,
    setTabAuditReadOnly,
    openConversation,
    loadEarlierMessages,
  }
}
