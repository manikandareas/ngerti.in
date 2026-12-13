import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useDesktopDevice } from '../../hooks/useThisComputer'
import { t } from '../../i18n'
import { refreshRuntimeLists } from '../../lib/query/runtime'
import { usesWorkspaceClient } from '../../workspace-client'
import { renameWorkspaceDevice } from '../../workspace-machines'
import { workspaceDesktopBridge } from '../../workspace-oauth'

import { DeviceActivityList } from './DeviceActivityList'
import { Field, LoadFailed, SectionHeader } from './shared'
import { inputClasses } from './styles'

import type { DeviceIdentity } from '../../api'

type Props = {
  currentTeamId?: string
  onOpenConversation?: (sessionId: string) => void
}

export function LocalExecSection(props: Props) {
  return (
    <div>
      <SectionHeader
        title={t('Local exec')}
        description={t(
          'Keep Ngertiin open and signed in to use this computer for local exec. Your Bots and tasks can use it once its connection is ready, and so can those of teammates who manage this computer.',
        )}
      />
      {usesWorkspaceClient ? <WorkspaceLocalExec {...props} /> : <ElectronLocalExec {...props} />}
    </div>
  )
}

function WorkspaceLocalExec(props: Props) {
  const client = useQueryClient()
  const userId = useCurrentUser()?.id
  const device = useDesktopDevice()
  const deviceId = device.data
  const key = ['workspace-local-exec', userId, deviceId] as const
  const identity = useQuery({
    queryKey: key,
    enabled: Boolean(userId && deviceId),
    queryFn: async () => {
      const { devices } = await api.boxListDevices()

      return devices.find(
        (row) => row.ownerUserId === userId && row.deviceId === deviceId && !row.box,
      ) ?? null
    },
    retry: false,
  })

  if (device.isError || identity.isError)
    return (
      <LoadFailed
        message={t('Couldn’t load this computer.')}
        onRetry={() => void (device.isError ? device.refetch() : identity.refetch())}
      />
    )
  if (device.isLoading || identity.isLoading)
    return <div aria-busy="true" className="h-16 animate-pulse rounded-lg bg-state-selected" />
  const current = identity.data

  if (!current)
    return (
      <p className="text-[13px] text-secondary">
        {workspaceDesktopBridge()
          ? t('Start the local runtime to connect this computer.')
          : t('Open Ngertiin Desktop to manage this computer.')}
      </p>
    )

  return (
    <LocalExecIdentity
      {...props}
      key={`${userId}/${current.deviceId}`}
      identity={current}
      auditDeviceId={current.deviceId}
      onRename={async (label) => {
        await renameWorkspaceDevice(current.deviceId, label)
        await client.cancelQueries({ queryKey: key, exact: true })
        client.setQueryData(key, { ...current, label })
        void refreshRuntimeLists(client)
      }}
    />
  )
}

function ElectronLocalExec(props: Props) {
  const [identity, setIdentity] = useState<DeviceIdentity | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false

    void api
      .deviceGetIdentity()
      .then((result) => {
        if (cancelled) return
        setIdentity(result)
        setFailed(false)
      })
      .catch((err: unknown) => {
        if (!cancelled) setFailed(true)
        toast.apiError(t('Could not load this computer'), err)
      })

    return () => {
      cancelled = true
    }
  }, [attempt])

  if (!identity)
    return failed ? (
      <LoadFailed
        message={t('Couldn’t load this computer.')}
        onRetry={() => setAttempt((value) => value + 1)}
      />
    ) : (
      <div aria-busy="true" className="h-16 animate-pulse rounded-lg bg-state-selected" />
    )

  return (
    <LocalExecIdentity
      {...props}
      key={identity.deviceId}
      identity={identity}
      onRename={async (label) => setIdentity(await api.deviceSetLabel(label))}
    />
  )
}

function LocalExecIdentity({
  identity,
  auditDeviceId,
  onRename,
  currentTeamId,
  onOpenConversation,
}: Props & {
  identity: Pick<DeviceIdentity, 'label'>
  auditDeviceId?: string
  onRename: (label: string) => Promise<void>
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const [savingLabel, setSavingLabel] = useState(false)
  const label = draft ?? identity.label
  const trimmedLabel = label.trim()
  const canSaveLabel = trimmedLabel !== identity.label && trimmedLabel.length > 0 && !savingLabel

  async function saveLabel(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!canSaveLabel) return
    setSavingLabel(true)
    try {
      await onRename(trimmedLabel)
      setDraft(null)
      toast.success(t('Computer renamed'))
    } catch (err) {
      toast.apiError(t('Could not rename this computer'), err)
    } finally {
      setSavingLabel(false)
    }
  }

  return (
    <div className="space-y-5">
      <form onSubmit={(e) => void saveLabel(e)}>
        <Field
          label={t('Computer name')}
          hint={t('Shown wherever this computer can be picked for local exec.')}
        >
          <div className="flex items-center gap-2">
            <input
              type="text"
              maxLength={200}
              value={label}
              onChange={(e) => setDraft(e.target.value)}
              className={inputClasses}
            />
            <Button
              type="submit"
              size="sm"
              disabled={!canSaveLabel}
              className="h-10 flex-shrink-0 px-4"
            >
              {savingLabel ? t('Saving…') : t('Save')}
            </Button>
          </div>
        </Field>
      </form>

      <DeviceActivityList
        deviceId={auditDeviceId}
        currentTeamId={currentTeamId}
        onOpenConversation={onOpenConversation}
      />
    </div>
  )
}
