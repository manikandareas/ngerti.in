import { useQueries } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from '../../../api'
import { AgentProviderIcon } from '../../../components/agent/panel/icons'
import { ModelSelector } from '../../../components/agent/panel/ModelSelector'
import { useRuntimeModelConfig } from '../../../components/agent/panel/useRuntimeModelConfig'
import { setupRuntimeName } from '../../../lib/agentName'
import { concreteModelChoices } from '../../../lib/modelChoices'
import { FirstBot } from './FirstBot'
import { firstAvatar } from './firstAvatar'
import { FirstChatRuntimeSelect } from './FirstChatRuntimeSelect'
import { useFirstChatRuntimes } from './useFirstChatRuntimes'

import type { FirstBotSetup } from '../../../api/proactive'
import type { SessionConfigPick } from '../../../api/session-config-types'

export function CreateFirstBot({
  teamId,
  onBack,
  onFinish,
}: {
  teamId: string
  onBack: () => void
  onFinish: (id?: string, bot?: FirstBotSetup) => void
}) {
  const { available, runtimes } = useFirstChatRuntimes(teamId)
  const [selection, setSelection] = useState<string>()
  const [pick, setPick] = useState<SessionConfigPick>({})

  // Pin the account even when a device refresh reorders or removes entries.
  if (selection === undefined && available.length) setSelection(available[0].id)
  const active = available.find((item) => item.id === selection)
  const control = useRuntimeModelConfig(teamId, active?.id, pick, setPick)
  const others = available.filter((item) => item.id !== active?.id)
  const catalogs = useQueries({
    queries: others.map((item) => ({
      queryKey: ['onboarding-models', teamId, item.id],
      queryFn: () => api.atlasGetRuntimeModelConfig(teamId, item.id, {}),
      staleTime: 15000,
      retry: false,
    })),
  })
  const data = control.data
  const model = data?.options.find((option) => option.kind === 'model')
  const choices = available.flatMap((runtime) => {
    const option =
      runtime === active
        ? model
        : catalogs[others.indexOf(runtime)]?.data?.options.find((item) => item.kind === 'model')

    if (!option) return []
    const { choices, current } = concreteModelChoices(
      option.options.map((item) => ({ ...item, id: item.value })),
      option.currentValue,
    )

    return choices.map((item) => ({
      runtime,
      current: current === item.value,
      value: JSON.stringify([runtime.id, item.value]),
      model: item.value,
      name: `${setupRuntimeName(runtime, available)}/${item.name}`,
      description: item.description,
    }))
  })
  const current = choices.find((item) => item.runtime === active && item.current)
  const grouped = available.length > 1 && model && data && choices.length
  const menu = grouped
    ? {
        ...control,
        data: {
          ...data,
          options: data.options.map((option) =>
            option === model
              ? { ...model, currentValue: current?.value ?? model.currentValue, options: choices }
              : option,
          ),
        },
        select: (input: Parameters<typeof control.select>[0]) => {
          if (input.configId !== 'model') return control.select(input)
          const chosen = choices.find((item) => item.value === input.value)

          if (chosen) {
            setSelection(chosen.runtime.id)
            setPick({ model: chosen.model })
          }
        },
      }
    : control
  const missing = Boolean(selection && !active)
  const pending = Boolean(active && (control.loading || control.saving))
  const fallback =
    missing ||
    (!model && !control.loading && available.length > 1) ||
    catalogs.some(
      (result) => !result.isLoading && !result.data?.options.some((item) => item.kind === 'model'),
    )
  const picker = (
    <div className="space-y-2">
      {fallback && available.length > 0 && (
        <FirstChatRuntimeSelect
          runtimes={available}
          active={active}
          onValueChange={(id) => {
            setSelection(id)
            setPick({})
          }}
        />
      )}
      {active ? (
        control.loading ? (
          <p className="text-sm text-secondary">Loading models…</p>
        ) : data?.status === 'unsupported' ? (
          <p className="text-sm text-secondary">Use the runtime’s default model.</p>
        ) : (
          <div className="gb-field gb-picker">
            <AgentProviderIcon provider={active.provider} className="size-5 shrink-0" />
            <ModelSelector hero disabled={false} control={menu} />
          </div>
        )
      ) : (
        <p className="text-sm text-secondary">
          {missing
            ? 'Your selected runtime disconnected. Reconnect or choose another runtime.'
            : 'Connect a runtime now or add one in your Bot chat later.'}
        </p>
      )}
    </div>
  )

  return (
    <FirstBot
      onBack={onBack}
      picker={picker}
      disabled={
        pending ||
        missing ||
        runtimes.isLoading ||
        data?.status === 'offline' ||
        Boolean(control.error)
      }
      connected={Boolean(active)}
      onCreate={({ name, look }) =>
        onFinish(active?.id, {
          name,
          avatar: firstAvatar(look),
          ...(active ? { initialSessionConfig: pick } : {}),
        })
      }
    />
  )
}
