import type { ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { RUNTIME_INSTANCES_CHANGED } from '../../hooks/useRuntimeInstances'
import { useTeamComputers } from '../../hooks/useTeamComputers'
import { useDesktopRuntimeStatus, useThisComputer } from '../../hooks/useThisComputer'
import { useWorkspaceTab } from '../../hooks/useWorkspaceTab'
import { t } from '../../i18n'
import { isThisComputer } from '../../lib/agentName'
import { queryKeys } from '../../lib/query/keys'

import { ChevronDown, Monitor } from 'lucide-react'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'
import { RuntimeHighlight } from './RuntimeHighlight'
import {
  BOX_METRICS_POLL_MS,
  boxAgents,
  boxPollMs,
  boxSetupFailed,
  vanishedBoxes,
} from './boxPresentation'
import { boxRestartEnded } from './boxRestartPresentation'
import { boxRestarts } from './boxRestartStore'
import { BoxRow } from './BoxRow'

import { useAdminName } from './useAdminName'
import { useAgentDevices } from './useAgentDevices'

import './BoxLoading.css'

import type { AgentDevice } from '../../api'
import type { RuntimeInstance } from '../../types/runtime'

// Metrics change every reading without changing the runtime catalog.
function deviceConfiguration({
  metrics: _metrics,
  metricsStatus: _status,
  metricsReceivedAt: _received,
  ...device
}: AgentDevice) {
  return device
}

/** The signed-in user's own Boxes, above the team's agents. Hidden when the backend has no Box provider. */
export function BoxSection({
  overview,
  controls,
  content,
  children,
  onSettings,
  onSync,
  localMenu,
  teamId,
  instances,
  onSelect,
  canCreate,
}: {
  overview: boolean
  controls: ReactNode
  content: ReactNode
  children: (device?: AgentDevice) => ReactNode
  onSettings?: () => void
  onSync?: () => void
  localMenu?: ReactNode
  teamId: string
  /** Only the team's administrators add computers, from the page's Add computer; the backend enforces it. */
  canCreate: boolean
  instances: RuntimeInstance[]
  onSelect: (runtimeId: string) => void
}) {
  const thisComputer = useThisComputer()
  const client = useQueryClient()
  const desktop = useDesktopRuntimeStatus(useCurrentUser()?.id, 'registration').data
  const running = desktop?.phase === 'running'
  const previous = useRef<AgentDevice[]>([])
  const { isActive } = useWorkspaceTab()
  const {
    list,
    error: loadError,
    reload,
  } = useAgentDevices(
    // A restarting host comes back without the user acting.
    (next) =>
      boxRestarts.current().size ? BOX_METRICS_POLL_MS : boxPollMs(next.devices, false, running),
    // Refresh an initially empty list when this desktop finishes registering.
    JSON.stringify([teamId, desktop?.deviceId, running]),
    {
      metrics: true,
      enabled: isActive,
      teamId,
    },
  )

  useEffect(() => {
    if (!list) return
    const devices = list.devices.map(deviceConfiguration)

    client.setQueryData(queryKeys.teamComputers(teamId), { ...list, devices })
    // The agents under each Box come from the runtime catalog: refresh it when the list changes.
    if (JSON.stringify(previous.current.map(deviceConfiguration)) !== JSON.stringify(devices))
      window.dispatchEvent(new Event(RUNTIME_INSTANCES_CHANGED))
    for (const device of vanishedBoxes(previous.current, list.devices)) {
      const { title, description } = boxSetupFailed(device.label)

      toast.error(title, description)
    }
    for (const { device, kind, outcome } of boxRestarts.settle(list.devices, teamId)) {
      const notice = device && boxRestartEnded(kind, outcome, device.label, !device.box)

      if (notice?.tone === 'error') toast.error(notice.title, notice.description)
      else if (notice) toast.success(notice.title, notice.description)
    }
    previous.current = list.devices
  }, [client, list, teamId])

  // A background window pauses metrics. Keep the same server presence as the
  // desktop card until the visible shelf has a live reading for this team.
  const presence = useTeamComputers(isActive && running && !list && !loadError ? teamId : undefined)
  const owned = list?.devices ?? presence
  // Members cannot create a Box: say who can, where the button would be. With cloud
  // computers on this deployment each member makes their own, so there is no one to ask.
  const askAdmin =
    Boolean(list?.boxAvailable) && !list?.cloudComputers && !(canCreate || list?.canCreateBox)
  const admin = useAdminName(teamId, askAdmin)

  const [choice, setChoice] = useState('')
  const [highlight, setHighlight] = useState<string | null>(null)
  const here = (device: AgentDevice) =>
    isThisComputer(thisComputer, { userId: device.ownerUserId, deviceId: device.deviceId })
  const keyOf = (device: AgentDevice) => JSON.stringify([device.ownerUserId, device.deviceId])
  const active =
    owned?.find((device) => keyOf(device) === choice) ?? owned?.find(here) ?? owned?.[0]
  const name = active && here(active) ? t('This computer') : active?.label
  return (
    <section aria-label={t('Computers')} className="min-w-0">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-line-control/60 pb-4 text-[13px] text-secondary">
        {overview && owned && owned.length > 1 ? (
          <Menu>
            <MenuTrigger className="flex min-w-0 max-w-full items-center gap-2 hover:text-main">
              <Monitor className="size-4 shrink-0" />
              <span className="truncate">{name}</span>
              <ChevronDown className="size-3.5 shrink-0" />
            </MenuTrigger>
            <MenuContent align="start">
              {owned.map((device) => (
                <MenuItem key={keyOf(device)} onClick={() => setChoice(keyOf(device))}>
                  {device.label}
                  {here(device) && ' · ' + t('This computer')}
                </MenuItem>
              ))}
            </MenuContent>
          </Menu>
        ) : (
          <span className="flex min-w-0 items-center gap-2">
            <Monitor className="size-4 shrink-0" />
            <span className="truncate">
              {overview
                ? (name ?? t('Computers'))
                : thisComputer
                  ? t('This computer')
                  : t('Workspace')}
            </span>
          </span>
        )}
        {controls}
      </div>
      {content}
      {overview && (
        <RuntimeHighlight.Provider value={{ highlight, setHighlight }}>
          {askAdmin && (
            <p className="text-xs text-tertiary">
              {admin
                ? t('Ask {name} to rent a computer from Ngertiin.', { name: admin })
                : t('Administrators rent computers from Ngertiin.')}
            </p>
          )}
          <div
            className={clsx('box-loading t-skel', owned && 'is-revealed')}
            aria-busy={!owned && !loadError}
          >
            {!list && loadError ? (
              <div
                role="status"
                className="flex h-[240px] items-center gap-3 text-[12px] text-tertiary"
              >
                {t('Could not load computers.')}
                <Button size="sm" variant="secondary" onClick={reload}>
                  {t('Retry')}
                </Button>
              </div>
            ) : (
              <div className="t-skel-skeleton is-pulsing" aria-hidden="true">
                <div className="flex w-[300px] flex-col">
                  <div className="mx-[10px] mb-[42px] mt-[44px] h-[184px] rounded-xl bg-state-selected" />
                  <div className="h-px bg-state-selected" />
                  <div className="mt-3 h-4 w-40 rounded bg-state-selected" />
                  <div className="mt-2 h-3 w-52 rounded bg-state-selected" />
                </div>
              </div>
            )}
            <div className="t-skel-content">
              {active ? (
                <BoxRow
                  key={keyOf(active)}
                  localMenu={localMenu}
                  thisComputer={here(active)}
                  teamId={teamId}
                  device={active}
                  agents={boxAgents(active.deviceId, instances).filter(
                    (agent) =>
                      !active.ownerUserId || agent.local?.ownerUserId === active.ownerUserId,
                  )}
                  onSelect={onSelect}
                  onChanged={reload}
                  onSettings={onSettings}
                  onSync={onSync}
                />
              ) : (
                owned && (
                  <p className="py-12 text-center text-sm text-tertiary">
                    {t('No computers connected.')}
                  </p>
                )
              )}
            </div>
          </div>
          {children(active)}
        </RuntimeHighlight.Provider>
      )}
    </section>
  )
}
