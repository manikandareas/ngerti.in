import { Dialog } from '@base-ui/react/dialog'
import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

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

import { AccountChoices } from './AccountChoices'
import { BoxAgentSetup } from './BoxAgentSetup'
import { boxAgents, BOX_CREATING_POLL_MS } from './boxPresentation'
import type { AgentDevice, LocalAgentProvider } from '../../api/device-types'
import { AddAgentChoices } from './AddAgentChoice'
import { BoxAgentForm } from './BoxAgentStep'
import { JoinDialog } from './JoinDialog'
import { RegisteredLocalRuntimes } from './RegisteredLocalRuntimes'
import { RuntimeLoginDialog } from './RuntimeLoginDialog'
import { StepActions } from './StepActions'
import { useAgentDevices } from './useAgentDevices'
import { useInstaboxAccounts } from './useInstaboxAccounts'

import type { BoxJoin } from './joinCommand'
import type { RuntimeInstance } from '../../types/runtime'
import type { CSSProperties } from 'react'

type Step = 'accounts' | 'choose' | 'local' | 'box'

const TITLE: Record<Step, string> = {
  accounts: t('Connect account'),
  choose: t('Add computer'),
  local: t('This computer'),
  box: t('Rent a computer from Ngertiin'),
}
const CLOUD_TITLE = t('Cloud computer')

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
  const inventory = useAgentDevices(
    (next) =>
      next.devices.some(
        ({ privateComputer, box }) =>
          privateComputer &&
          box &&
          (box.state === 'creating' || box.state === 'connecting' || box.updateStartedAt),
      )
        ? BOX_CREATING_POLL_MS
        : 0,
    JSON.stringify([teamId, userId]),
    { teamId },
  )
  const devices = inventory.list
  const computers = (devices?.devices ?? []).filter(
    (device) =>
      device.privateComputer &&
      device.ownerUserId === userId &&
      device.access === 'owner' &&
      (device.online || device.box),
  )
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
  // Return to the first-chat picker without choosing a billing source or starting a turn.
  const teamKeyReady =
    createdDeviceId &&
    firstChatAccounts?.some(
      (account) => account.local?.deviceId === createdDeviceId && account.apiKeyOf?.scope === 'org',
    )

  useEffect(() => {
    if (teamKeyReady && !requested && !adding && !signingIn && !join) onClose()
  }, [teamKeyReady, requested, adding, signingIn, join, onClose])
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
  const title = step === 'box' && cloudComputer ? CLOUD_TITLE : TITLE[step]
  const added = (runtimeId: string) => {
    window.dispatchEvent(new Event(RUNTIME_INSTANCES_CHANGED))
    onAdded?.(runtimeId)
    onClose()
  }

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
        <Dialog.Backdrop className="fixed inset-0 z-[1000] bg-black/40 backdrop-blur-sm transition-opacity duration-[var(--modal-open-dur)] ease-[var(--modal-ease)] data-[ending-style]:opacity-0 data-[ending-style]:duration-[var(--modal-close-dur)] data-[starting-style]:opacity-0 motion-reduce:transition-none" />
        <Dialog.Popup className="fixed left-1/2 top-1/2 z-[1001] w-[560px] max-w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-xl border border-line-control bg-surface-sheet shadow-2xl shadow-black/50 outline-none transition-[opacity,transform] duration-[var(--modal-open-dur)] ease-[var(--modal-ease)] data-[ending-style]:scale-[var(--modal-scale-close)] data-[ending-style]:opacity-0 data-[ending-style]:duration-[var(--modal-close-dur)] data-[starting-style]:scale-[var(--modal-scale)] data-[starting-style]:opacity-0 motion-reduce:transition-none">
          <div className="flex items-center justify-between border-b border-line-control px-5 py-4">
            <Dialog.Title className="text-[14px] font-semibold text-main">{title}</Dialog.Title>
            <Dialog.Close
              aria-label={t('Close')}
              className="flex h-7 w-7 items-center justify-center rounded-md text-tertiary hover:bg-state-hover hover:text-main"
            >
              <X className="h-3.5 w-3.5" />
            </Dialog.Close>
          </div>
          <div className="max-h-[70vh] overflow-y-auto">
            <div className="t-resize overflow-hidden">
              <div ref={autoHeight} className="px-5 py-4">
                <div
                  key={step}
                  className="t-nav-stack__layer"
                  data-anim={dir === null ? undefined : 'enter'}
                  style={{ '--nav-dir': dir ?? 0 } as CSSProperties}
                >
                  {creatingCloud ? (
                    <p role="status" className="text-sm text-secondary">
                      {t('Creating computer…')}
                    </p>
                  ) : inventory.error || catalog.error ? (
                    <Button size="sm" variant="ghost" onClick={refresh}>
                      {t('Retry loading accounts')}
                    </Button>
                  ) : !devices || catalog.loading ? (
                    <p role="status" className="text-sm text-secondary">
                      {t('Checking accounts…')}
                    </p>
                  ) : step === 'accounts' ? (
                    <AccountChoices
                      teamId={teamId}
                      computers={computers}
                      instances={catalog.instances}
                      footer={footer}
                      onComputer={() => go('choose')}
                      onSignIn={setSigningIn}
                      onCreate={(device, provider) => setAdding({ device, provider })}
                      refresh={refresh}
                    />
                  ) : (
                    step === 'choose' && (
                      <AddAgentChoices
                        boxAvailable={boxAvailable}
                        cloudComputer={cloudComputer}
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
          <div ref={setFooter} className="border-t border-line-control" />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
