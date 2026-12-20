import { useQueryClient } from '@tanstack/react-query'
import { Crown } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { useProactiveSettings } from '../../api/proactive'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { LocalAgentSetupCards } from '../../views/onboarding/setup/LocalAgentsStep'
import { applyChange } from '../channels/agentChanges'
import { Button } from '../ui/button'
import { toast } from '../ui/toast'

import { setListedChiefOfStaff } from './agentSessions'
import { NewBotModal } from './NewBotModal'
import { NewBotForm } from './NewChatButton'

import type { ProactiveSettings } from '../../api/proactive'

export function ChiefSelectionDialog({
  teamId,
  target,
  onClose,
}: {
  teamId: string
  target?: string
  onClose: () => void
}) {
  const client = useQueryClient()
  const settings = useProactiveSettings(teamId)
  const [candidate, setCandidate] = useState(target)
  const [create, setCreate] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [snapshot, setSnapshot] = useState<ProactiveSettings | undefined>(settings.data)
  const current = snapshot ?? settings.data
  const chosen = current?.candidates.find((row) => row.sessionId === candidate)
  const previous = current?.chiefName
  const formOpen = create && !connecting
  const title = create
    ? connecting
      ? t('Connect account')
      : t('New Bot')
    : previous
      ? t('Change Chief of Staff')
      : t('Choose a Chief of Staff')

  async function save() {
    if (busy || !chosen || !current) return
    setBusy(true)
    try {
      const next = await api.agentSetChiefOfStaff(chosen.sessionId, teamId, current.chiefRevision)

      client.setQueryData(queryKeys.proactive(teamId), next)
      if (next.chiefBotId) await setListedChiefOfStaff(client, teamId, next.chiefBotId)
      for (const sessionId of [
        current.chiefBotId,
        next.chiefBotId,
        current.dmChannelId,
        next.dmChannelId,
      ])
        if (sessionId) applyChange(client, { teamId, sessionId })
      toast.success(t('{name} is your Chief of Staff', { name: next.chiefName ?? chosen.title }))
      onClose()
    } catch (error) {
      const result = await settings.refetch()

      if (result.data && result.data.chiefRevision !== current.chiefRevision) {
        toast.error(
          t('Your Chief of Staff changed'),
          t('{name} is your Chief of Staff', { name: result.data.chiefName ?? '' }),
        )
        void client.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
        onClose()
      } else toast.apiError(t('Could not change Chief of Staff'), error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <NewBotModal
      scene={connecting ? 'computer' : 'hello'}
      open
      title={title}
      width={connecting ? 600 : create ? 460 : 440}
      onClose={() => {
        if (connecting) setConnecting(false)
        else if (!busy) onClose()
      }}
    >
      <div
        className={
          formOpen
            ? 'titlebar-no-drag'
            : 'titlebar-no-drag space-y-4 px-5 pt-1 pb-5 text-[13px] text-secondary'
        }
      >
        {create ? (
          <>
            {connecting && (
              <LocalAgentSetupCards teamId={teamId} onCloud={() => setConnecting(false)} />
            )}
            <div hidden={connecting}>
              <NewBotForm
                teamId={teamId}
                onNeedRuntime={() => setConnecting(true)}
                onClose={() => setCreate(false)}
                onCreated={() => {
                  void settings.refetch().then(({ data }) => {
                    setSnapshot(data)
                    const added = data?.candidates.filter(
                      (item) =>
                        !current?.candidates.some((prev) => prev.sessionId === item.sessionId),
                    )

                    if (added?.length === 1) setCandidate(added[0]?.sessionId)
                    void client.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
                    setCreate(false)
                  })
                }}
              />
            </div>
            {connecting && (
              <Button variant="ghost" onClick={() => setConnecting(false)}>
                {t('Back')}
              </Button>
            )}
          </>
        ) : chosen ? (
          <>
            <p className="leading-relaxed text-main">
              {previous
                ? t('Replace {previous} with {next} as Chief of Staff for your account?', {
                    previous,
                    next: chosen.title,
                  })
                : t('Make {name} Chief of Staff for your account?', { name: chosen.title })}
            </p>
            <p className="leading-relaxed">
              {previous &&
                t('{name} will remain a Bot and keep the existing chat.', { name: previous })}{' '}
              {t('New proactive updates will go to {name} in a private chat in each workspace.', {
                name: chosen.title,
              })}
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" disabled={busy} onClick={onClose}>
                {t('Cancel')}
              </Button>
              <Button disabled={busy} onClick={() => void save()}>
                {previous ? t('Replace') : t('Make Chief of Staff')}
              </Button>
            </div>
          </>
        ) : (
          <>
            <p>
              {current?.candidates.length
                ? t('Choose a private Bot for your account.')
                : t('Create a private Bot before changing your Chief of Staff.')}
            </p>
            <div className="max-h-72 overflow-auto">
              {current?.candidates.map((row) => (
                <button
                  type="button"
                  key={row.sessionId}
                  onClick={() => setCandidate(row.sessionId)}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-main hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus"
                >
                  <Crown className="size-4 shrink-0 text-tertiary" />
                  <span className="truncate">{row.title}</span>
                </button>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={onClose}>
                {t('Cancel')}
              </Button>
              <Button variant="secondary" onClick={() => setCreate(true)}>
                {t('Create Bot')}
              </Button>
            </div>
          </>
        )}
      </div>
    </NewBotModal>
  )
}
