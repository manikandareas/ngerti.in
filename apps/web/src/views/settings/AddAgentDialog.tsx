import { Dialog } from '@base-ui/react/dialog'
import { useRef, useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useAutoHeight } from '../../hooks/useAutoHeight'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useDialogPresence } from '../../hooks/useDialogPresence'
import { RUNTIME_INSTANCES_CHANGED, useRuntimeInstances } from '../../hooks/useRuntimeInstances'
import { useDesktopRuntimeStatus } from '../../hooks/useThisComputer'
import { t } from '../../i18n'
import { workspaceDesktopBridge } from '../../workspace-oauth'

import { isOwnComputer } from './accountComputers'
import { AccountChoices } from './AccountChoices'
import { AddAgentChoices, AddAgentHeader } from './AddAgentChoice'
import { BoxAgentSetup } from './BoxAgentSetup'
import { BoxAgentForm } from './BoxAgentStep'
import { boxAgents } from './boxPresentation'
import { JoinDialog } from './JoinDialog'
import { RegisteredLocalRuntimes } from './RegisteredLocalRuntimes'
import { RuntimeLoginDialog } from './RuntimeLoginDialog'
import { StepActions } from './StepActions'
import { useAgentDevices } from './useAgentDevices'
import { cloudSetupPoll, useCloudAccountCheck } from './useCloudAccountCheck'
import { useInstaboxAccounts } from './useInstaboxAccounts'
import { useTeamKeySetup } from './useTeamKeySetup'

import type { Step } from './AddAgentChoice'
import type { BoxJoin } from './joinCommand'
import type { AgentDevice, LocalAgentProvider } from '../../api/device-types'
import type { RuntimeInstance } from '../../types/runtime'
import type { CSSProperties } from 'react'

export function AddAgentDialog({
  teamId,
  onClose,
  onAdded,
  firstChatAccounts,
  onBoxCreated,
  onBack,
}: {
  teamId: string
  onClose: () => void
  onAdded?: (runtimeId: string) => void
  firstChatAccounts?: readonly RuntimeInstance[]
  /** Opens on the cloud computer and, once one is made, closes and hands off here. */
  onBoxCreated?: () => void
  /** Where Back from the cloud computer goes when the dialog opened on it. */
  onBack?: () => void
}) {
  const [requested, setStep] = useState<Step>()
  const [creatingCloud, setCreatingCloud] = useState(false)
  const [createdDeviceId, setCreatedDeviceId] = useState<string>()
  const [adding, setAdding] = useState<{ device: AgentDevice; provider: LocalAgentProvider }>()
  const userId = useCurrentUser()?.id
  const host = useDesktopRuntimeStatus(userId)
  const localAvailable =
    Boolean(workspaceDesktopBridge()?.localRuntime) && host.data?.phase !== 'unavailable'
  const catalog = useRuntimeInstances(teamId)
  const inventory = useAgentDevices(cloudSetupPoll, JSON.stringify([teamId, userId]), { teamId })
  const devices = inventory.list
  const computers = (devices?.devices ?? []).filter((device) => isOwnComputer(device, userId))
  const [computerId, selectComputer] = useState<string>()

  if (computerId === undefined && computers.length) selectComputer(computers[0].deviceId)
  const currentComputer = computers.find((entry) => entry.deviceId === computerId)
  const step =
    requested ?? (!devices || computers.length ? 'accounts' : onBoxCreated ? 'box' : 'choose')
  const refresh = () => {
    inventory.reload()
    catalog.refresh()
  }
  const startCloud = async () => {
    if (creatingCloud) return
    setCreatingCloud(true)
    try {
      const device = await api.boxCreate(t('Cloud computer'), teamId)

      setCreatedDeviceId(device.deviceId)
      selectComputer(device.deviceId)
      setStep(undefined)
    } catch (error) {
      toast.apiError(t('Could not create computer'), error)
    } finally {
      refresh()
      setCreatingCloud(false)
    }
  }
  const deploymentBoxes = devices?.boxAvailable === true
  const cloudComputer = devices?.cloudComputers === true
  const instaboxAccounts = useInstaboxAccounts(teamId)
  // Each member can create their own cloud computer once.
  const boxAvailable =
    devices?.canCreateBox === true && (deploymentBoxes || instaboxAccounts.length > 0)
  const [signingIn, setSigningIn] = useState<RuntimeInstance | null>(null)
  const [join, setJoin] = useState<BoxJoin | null>(null)
  const checkingCloud = useCloudAccountCheck(
    !requested && !adding && !signingIn && !join ? createdDeviceId : undefined,
    computers,
    catalog,
    firstChatAccounts,
    onClose,
  )
  // Skip the step slide while the dialog itself opens.
  const [dir, setDir] = useState<number | null>(null)
  const go = (next: Step) => {
    setDir(next === 'choose' ? -1 : 1)
    setStep(next)
  }
  const presence = useDialogPresence(onClose)
  // The Box step's say on closing, so a Box being made or the plans over it keep the dialog open.
  const closeGuard = useRef<(() => boolean) | null>(null)
  const [footer, setFooter] = useState<HTMLDivElement | null>(null)
  const autoHeight = useAutoHeight<HTMLDivElement>()
  const teamAccess = Boolean(
    firstChatAccounts &&
    catalog.instances.some((item) =>
      item.chat?.keys.some((key) => key.scope === 'org' && !key.blocked),
    ),
  )
  const waiting = creatingCloud || !devices || catalog.loading || checkingCloud
  const added = (runtimeId: string) => {
    window.dispatchEvent(new Event(RUNTIME_INSTANCES_CHANGED))
    onAdded?.(runtimeId)
    onClose()
  }

  const keys = useTeamKeySetup(teamId, onClose)

  if (keys.dialog) return keys.dialog
  if (join) return <JoinDialog join={join} onClose={onClose} />
  if (adding)
    return (
      <BoxAgentSetup
        teamId={teamId}
        device={adding.device}
        provider={adding.provider}
        quick={
          !boxAgents(adding.device.deviceId, catalog.instances).some(
            (agent) => agent.provider === adding.provider,
          )
        }
        agents={boxAgents(adding.device.deviceId, catalog.instances)}
        onDone={(id) => (id ? added(id) : onClose())}
      />
    )
  if (signingIn)
    return (
      <RuntimeLoginDialog
        teamId={teamId}
        instance={signingIn}
        onClose={(connected) => (connected ? added(signingIn.id) : onClose())}
      />
    )

  return (
    <Dialog.Root
      {...presence}
      onOpenChange={(next) => {
        if (next || (closeGuard.current?.() ?? true)) presence.onOpenChange(next)
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-[1000] bg-black/40 transition-opacity duration-[var(--modal-open-dur)] ease-[var(--modal-ease)] data-[ending-style]:opacity-0 data-[ending-style]:duration-[var(--modal-close-dur)] data-[starting-style]:opacity-0 motion-reduce:transition-none" />
        <Dialog.Popup className="fixed left-1/2 top-1/2 z-[1001] flex max-h-[calc(100dvh-32px)] w-[500px] max-w-[calc(100vw-32px)] flex-col -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-[20px] border border-line-control bg-surface-sheet shadow-2xl shadow-black/50 outline-none transition-[opacity,transform] duration-[var(--modal-open-dur)] ease-[var(--modal-ease)] data-[ending-style]:scale-[var(--modal-scale-close)] data-[ending-style]:opacity-0 data-[ending-style]:duration-[var(--modal-close-dur)] data-[starting-style]:scale-[var(--modal-scale)] data-[starting-style]:opacity-0 motion-reduce:transition-none">
          <AddAgentHeader
            step={step}
            device={currentComputer}
            failed={Boolean(inventory.error || catalog.error)}
            waiting={waiting}
            cloud={cloudComputer && boxAvailable}
            teamAccess={teamAccess}
            initial={!requested && !onBoxCreated && !firstChatAccounts}
          />
          <div className="min-h-0 overflow-y-auto scrollbar-thin">
            <div className="t-resize overflow-hidden">
              <div ref={autoHeight} className="px-5 pt-3 pb-4">
                <div
                  key={step}
                  className="t-nav-stack__layer"
                  data-anim={dir === null ? undefined : 'enter'}
                  style={{ '--nav-dir': dir ?? 0 } as CSSProperties}
                >
                  {creatingCloud ? (
                    <p
                      role="status"
                      className="rounded-xl bg-surface-sunken p-3 text-sm text-secondary"
                    >
                      {t('Creating computer…')}
                    </p>
                  ) : inventory.error || catalog.error ? (
                    <Button className="min-h-10 w-full" variant="secondary" onClick={refresh}>
                      {t('Retry loading accounts')}
                    </Button>
                  ) : !devices || catalog.loading || checkingCloud ? (
                    <p
                      role="status"
                      className="rounded-xl bg-surface-sunken p-3 text-sm text-secondary"
                    >
                      {t('Checking accounts…')}
                    </p>
                  ) : step === 'accounts' ? (
                    <>
                      {keys.actions}
                      <AccountChoices
                        teamId={teamId}
                        computers={computers}
                        device={currentComputer}
                        select={selectComputer}
                        instances={catalog.instances}
                        footer={footer}
                        onComputer={() => go('choose')}
                        onSignIn={setSigningIn}
                        onCreate={(device, provider) => setAdding({ device, provider })}
                        refresh={refresh}
                      />
                    </>
                  ) : (
                    step === 'choose' && (
                      <AddAgentChoices
                        boxAvailable={boxAvailable}
                        cloudComputer={cloudComputer}
                        teamAccess={teamAccess}
                        footer={footer}
                        onCloud={() => (cloudComputer ? void startCloud() : go('box'))}
                        onLocal={localAvailable ? () => go('local') : undefined}
                        onJoin={() =>
                          void api
                            .boxJoinToken()
                            .then(setJoin, (error: unknown) =>
                              toast.apiError(t('Could not make a join command'), error),
                            )
                        }
                        onCancel={() =>
                          computers.length ? setStep(undefined) : presence.onOpenChange(false)
                        }
                      />
                    )
                  )}
                  {step === 'local' && (
                    <>
                      <RegisteredLocalRuntimes teamId={teamId} showAddComputer={false} />
                      <StepActions footer={footer} className="flex items-center justify-end gap-2">
                        <Button size="sm" variant="ghost" onClick={() => go('choose')}>
                          {t('Back')}
                        </Button>
                        <Button size="sm" onClick={() => presence.onOpenChange(false)}>
                          {t('Done')}
                        </Button>
                      </StepActions>
                    </>
                  )}
                  {step === 'box' &&
                    devices &&
                    !inventory.error &&
                    !catalog.error &&
                    !catalog.loading && (
                      <BoxAgentForm
                        teamId={teamId}
                        accounts={instaboxAccounts}
                        deployment={deploymentBoxes}
                        cloudComputer={cloudComputer}
                        footer={footer}
                        onCloseGuard={(guard) => {
                          closeGuard.current = guard
                        }}
                        onBack={
                          onBack ??
                          (() => {
                            refresh()
                            setStep(undefined)
                          })
                        }
                        onChosen={setSigningIn}
                        onCreated={
                          onBoxCreated
                            ? () => {
                                onClose()
                                onBoxCreated()
                              }
                            : undefined
                        }
                      />
                    )}
                </div>
              </div>
            </div>
          </div>
          {/* Every step's actions, pinned below the scrolling body as in Modal's footer. */}
          <div ref={setFooter} className="shrink-0" />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
