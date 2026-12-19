import type { PanelCtx } from './ctx'

// Each tab's latest fork history import, which a message sent meanwhile waits for.
const forkImports = new Map<string, Promise<void>>()

export function trackForkImport(tabId: string, task: Promise<void>) {
  forkImports.set(tabId, task)
}

/** The tab's latest fork history import, if it has one. */
export const forkImport = (tabId: string) => forkImports.get(tabId)

/** `decisionReplyTo`: the question a card's answer names. */
export type DispatchTurnCtx = { decisionReplyTo?: string } & Pick<
  PanelCtx,
  | 'currentUser'
  | 'credentialAccessRef'
  | 'kubeContextRef'
  | 'sendableCredentialAccess'
  | 'setTabs'
  | 'stoppedRunIdsRef'
  | 'syncTranscriptNow'
  | 'tabsRef'
  | 'teamId'
  | 'uploadingTabsRef'
  | 'urlRef'
>
