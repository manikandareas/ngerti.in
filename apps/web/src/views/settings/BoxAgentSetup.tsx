import { Loader2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { api } from '../../api'
import { AgentProviderIcon } from '../../components/agent/panel/icons'
import { RuntimeModal } from '../../components/runtime/RuntimeModal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { AGENT_PROVIDER } from '../../types/runtime'

import { agentNameTaken, defaultAgentName } from './boxPresentation'
import { RuntimeLoginBody } from './RuntimeLoginBody'
import { RuntimeLoginActions } from './RuntimeLoginDialog'
import { Field } from './shared'
import { inputClasses } from './styles'
import { useRuntimeLogin } from './useRuntimeLogin'

import type { AgentDevice, DeviceAgentInstance, LocalAgentProvider } from '../../api/device-types'
import type { RuntimeInstance } from '../../types/runtime'

const FORM = 'box-agent-setup-form'

/** The agent just made, as the sign-in knows an agent; the catalog lists it once signed in. */
function pendingInstance(agent: DeviceAgentInstance, device: AgentDevice): RuntimeInstance {
  return {
    id: agent.runtimeId,
    provider: agent.provider,
    label: t('{runtime} on {computer}', { runtime: agent.label, computer: device.label }),
    status: 'active',
    kind: 'local',
    createdAt: '',
    local: {
      ownerUserId: '',
      deviceId: device.deviceId,
      deviceLabel: device.label,
      instanceId: agent.instanceId,
      signedIn: false,
    },
  }
}

/**
 * A new agent on a Box, in one dialog: its settings, then its sign-in. It exists only once
 * signed in: made pending when the settings are confirmed, and removed again unless the
 * sign-in succeeds. `onDone` gets its runtime id when it does.
 */
export function BoxAgentSetup({
  teamId,
  device,
  provider,
  quick = false,
  agents,
  onDone,
}: {
  teamId: string
  device: AgentDevice
  provider: LocalAgentProvider
  quick?: boolean
  agents: RuntimeInstance[]
  onDone: (runtimeId: string | null) => void
}) {
  const { label, account } = AGENT_PROVIDER[provider]
  const [name, setName] = useState(() => defaultAgentName(agents, provider))
  const [creating, setCreating] = useState(quick)
  const [created, setCreated] = useState<DeviceAgentInstance | null>(null)
  const pendingId = useRef<string | null>(null)
  const left = useRef(false)
  const body = useRef<HTMLDivElement>(null)
  const instance = useMemo(() => created && pendingInstance(created, device), [created, device])
  // Idle until the agent exists; then it starts at once, the backend waiting for the agent.
  const login = useRuntimeLogin(
    teamId,
    instance,
    () => {
      if (!created || !instance) return
      // Ready rather than signed in: OpenCode's free models finish here with no sign-in, and
      // an API key is not checked until a turn runs.
      toast.success(t('{name} is ready.', { name: instance.label }))
      onDone(created.runtimeId)
    },
    true,
  )
  const { deviceId } = device
  const taken = agentNameTaken(agents, name)
  const remove = (instanceId: string) =>
    void api
      .boxRemoveAgent(deviceId, teamId, instanceId, false, true)
      .catch((cause: unknown) =>
        toast.apiError(t('Could not remove the unfinished runtime'), cause),
      )

  const create = async () => {
    if ((creating && pendingId.current) || left.current) return
    const chosen = name.trim()

    setCreating(true)
    try {
      // The provider's own name is the default the agent has without one.
      pendingId.current ??= crypto.randomUUID()
      const agent = await api.boxCreateAgent(
        deviceId,
        teamId,
        provider,
        chosen === label ? undefined : chosen,
        pendingId.current,
      )

      if (left.current) remove(agent.instanceId)
      else setCreated(agent)
    } catch (cause) {
      if (!left.current) toast.apiError(t('Could not add {name}', { name: label }), cause)
    } finally {
      setCreating(false)
    }
  }

  const leave = async () => {
    if (created) {
      if (!(await login.cancel())) return
      remove(created.instanceId)
    }
    left.current = true
    onDone(null)
  }

  // A first account uses the default name. Only additional accounts need a name.
  useEffect(() => {
    if (quick && !pendingId.current) void create()
  }, [quick])

  // Continue unmounts with step 1, so focus moves into the sign-in.
  useEffect(() => {
    if (created) body.current?.focus()
  }, [created])

  return (
    <RuntimeModal
      scene={login.failed ? 'repair' : created ? 'key' : 'computer'}
      open
      onClose={() => void leave()}
      title={
        created
          ? t('Sign in with {account}', { account })
          : t('New {name} runtime', { name: label })
      }
      description={
        quick
          ? device.label
          : created
            ? t('Step 2 of 2 · Sign in · {computer}', { computer: device.label })
            : t('Step 1 of 2 · Settings · {computer}', { computer: device.label })
      }
      closeOnBackdrop={false}
      footer={
        created ? (
          <RuntimeLoginActions state={login} onClose={() => void leave()} />
        ) : (
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button size="sm" variant="ghost" onClick={() => void leave()}>
              {t('Cancel')}
            </Button>
            <Button
              className="grow min-h-10"
              type="submit"
              form={FORM}
              disabled={creating || !name.trim()}
            >
              {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {creating ? t('Starting {name}…', { name: label }) : t('Continue')}
            </Button>
          </div>
        )
      }
    >
      {instance ? (
        <div
          ref={body}
          tabIndex={-1}
          className="space-y-4 px-5 pt-3 pb-2 outline-none"
          role="status"
          aria-live="polite"
        >
          <RuntimeLoginBody instance={instance} state={login} />
        </div>
      ) : quick && creating ? (
        <p role="status" className="px-5 py-4 text-sm text-secondary">
          {t('Preparing sign-in…')}
        </p>
      ) : (
        <form
          id={FORM}
          className="space-y-4 p-5"
          onSubmit={(event) => {
            event.preventDefault()
            if (name.trim() && !creating) void create()
          }}
        >
          <div className="flex items-center gap-2 text-[13px] text-main">
            <AgentProviderIcon provider={provider} className="h-4 w-4" />
            {label}
          </div>
          <Field
            label={t('Name')}
            hint={
              taken
                ? t('Another runtime on this computer already has this name.')
                : t(
                    'How this runtime appears on the computer and when choosing a runtime for a Bot or task.',
                  )
            }
          >
            <input
              aria-label={t('Runtime name')}
              className={inputClasses}
              value={name}
              maxLength={100}
              required
              autoFocus
              spellCheck={false}
              autoComplete="off"
              disabled={creating}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
        </form>
      )}
    </RuntimeModal>
  )
}
