import { useState } from 'react'

import { AgentProviderIcon } from '../../components/agent/panel/icons'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { setupRuntimeName, unavailable } from '../../lib/agentName'
import { AGENT_PROVIDER } from '../../types/runtime'
import { HarnessArt } from '../onboarding/setup/HarnessArt'

import { localRuntimeLoginControl } from './agentPresentation'
import { RuntimeLoginDialog } from './RuntimeLoginDialog'

import type { RuntimeInstance } from '../../types/runtime'

function runtimeStatus(runtime: RuntimeInstance) {
  if (runtime.status === 'disabled') return t('Disabled')
  const reason = unavailable(runtime)

  if (reason) return reason
  if (runtime.notReady) return t('Unavailable')
  if (runtime.local?.online !== true) return t('Connection status unknown')

  return runtime.local.signedIn === true ? undefined : t('Sign-in status unknown')
}

export function LocalRuntimeList({
  teamId,
  registered,
  onRefresh,
  onboarding = false,
  children,
}: {
  teamId?: string
  registered: RuntimeInstance[]
  onRefresh: () => void
  onboarding?: boolean
  children?: React.ReactNode
}) {
  const [loginRuntimeId, setLoginRuntimeId] = useState<string>()
  const loginRuntime = registered.find(({ id }) => id === loginRuntimeId)

  return (
    <>
      <ul
        className={
          onboarding
            ? 'grid grid-cols-2 overflow-hidden rounded-xl border border-line-control bg-surface-sheet @xl:grid-cols-4 [&>li]:outline [&>li]:outline-1 [&>li]:outline-line-control'
            : 'space-y-2'
        }
      >
        {registered.map((runtime) => {
          const login = localRuntimeLoginControl(runtime)
          const unavailableReason = runtimeStatus(runtime)

          return (
            <li
              key={runtime.id}
              className={
                onboarding
                  ? 'group flex min-w-0 flex-col items-center gap-2 bg-surface-sheet px-2 py-4'
                  : 'flex items-center gap-3 rounded-xl border border-line-control px-3 py-2.5'
              }
            >
              {!onboarding && (
                <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-surface-sunken">
                  <AgentProviderIcon provider={runtime.provider} className="size-5" />
                </span>
              )}
              {onboarding && <HarnessArt provider={runtime.provider} ready={!unavailableReason} />}
              <div className={onboarding ? 'w-full text-center' : 'min-w-0 flex-1'}>
                <p className="truncate text-[13px] font-medium text-main" title={runtime.label}>
                  {onboarding ? setupRuntimeName(runtime, registered) : runtime.label}
                </p>
                {!onboarding && (
                  <p className="text-[12px] text-tertiary">
                    {AGENT_PROVIDER[runtime.provider].label}
                  </p>
                )}
                {login.note && <p className="text-[12px] text-tertiary">{login.note}</p>}
              </div>
              {teamId && login.action ? (
                <Button variant="secondary" size="sm" onClick={() => setLoginRuntimeId(runtime.id)}>
                  {login.action}
                </Button>
              ) : (
                <span
                  className={
                    onboarding && !unavailableReason
                      ? 'flex h-8 items-center gap-1.5 text-xs text-success'
                      : 'flex max-w-full items-center gap-1.5 text-xs text-secondary'
                  }
                >
                  {!unavailableReason && (
                    <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-success" />
                  )}
                  {unavailableReason ?? t('Ready')}
                </span>
              )}
            </li>
          )
        })}
        {children}
      </ul>
      {loginRuntime && teamId && (
        <RuntimeLoginDialog
          teamId={teamId}
          instance={loginRuntime}
          apiKey={loginRuntime.local?.apiKey === true}
          onClose={() => {
            setLoginRuntimeId(undefined)
            onRefresh()
          }}
        />
      )}
    </>
  )
}
