import { parseAtlasError } from './api/errors'
import {
  authorizeWorkspaceOAuth,
  takeWorkspaceOAuthReturn,
  workspaceDesktopBridge,
  workspaceOAuthTarget,
} from './workspace-oauth'
import { request } from './workspace-request'

import type {
  PersonalCredential,
  PersonalCredentialDeepLinkPayload,
  PersonalCredentialProvider,
} from './types/personal-credentials'

const storageKey = 'ngertiin.personal-credential'

type Flow = { provider: PersonalCredentialProvider; state: string }
type Callback = Flow & { code?: string | null; error?: string | null }
type CredentialResult = PersonalCredentialDeepLinkPayload

export function startWorkspacePersonalCredential(
  provider: PersonalCredentialProvider,
  teamId?: string,
) {
  return request<{ authorizeUrl: string; state: string }>(
    `/personal-credentials/${provider}/start`,
    'POST',
    {
      teamId,
      workspaceReturn: workspaceOAuthTarget(),
    },
  )
}

async function claim({ provider, state, code, error }: Callback): Promise<CredentialResult> {
  if (error || !code) return { provider, error: error || 'missing_code' }

  try {
    const { login, teamId } = await request<PersonalCredential>(
      `/personal-credentials/${provider}/complete`,
      'POST',
      { state, code },
    )

    return { provider, login, ...(teamId && { teamId }) }
  } catch (failure) {
    return { provider, error: parseAtlasError(failure).code ?? 'exchange_failed' }
  }
}

export async function authorizeWorkspacePersonalCredential(flow: Flow, authorizeUrl: string) {
  const received = await authorizeWorkspaceOAuth(flow, authorizeUrl, storageKey)

  if (received) return claim({ ...received, provider: flow.provider })
}

const browserReturn = takeWorkspaceOAuthReturn('personal-credential')

function claimBrowserReturn() {
  if (!browserReturn) return null

  const state = browserReturn.get('state')
  const provider = browserReturn.get('provider') as PersonalCredentialProvider | null

  if (
    !state ||
    !provider ||
    sessionStorage.getItem(storageKey) !== JSON.stringify({ provider, state })
  )
    return null

  sessionStorage.removeItem(storageKey)

  return claim({
    provider,
    state,
    code: browserReturn.get('code'),
    error: browserReturn.get('error'),
  })
}

let browserResult: ReturnType<typeof claimBrowserReturn> | undefined
let announced = false

export function onWorkspacePersonalCredential(cb: (payload: CredentialResult) => void) {
  if (browserResult === undefined) browserResult = claimBrowserReturn()

  let active = true

  void browserResult?.then((result) => {
    if (active && !announced) {
      announced = true
      cb(result)
    }
  })

  return () => {
    active = false
  }
}

export async function openWorkspaceExternal(raw: string) {
  const url = new URL(raw)

  if (
    !['https:', 'http:', 'mailto:', 'slack:'].includes(url.protocol) ||
    url.username ||
    url.password
  ) {
    throw new Error('Refused to open a URL with a disallowed scheme.')
  }
  const desktop = workspaceDesktopBridge()

  if (desktop && url.protocol === 'https:') {
    await desktop.openExternal(url.href)
  } else {
    window.open(url.href, '_blank', 'noopener,noreferrer')
  }
}
