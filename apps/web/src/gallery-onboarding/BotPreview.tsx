import { ArrowRight } from 'lucide-react'
import { useEffect, useState } from 'react'

import { AgentProviderIcon } from '../components/agent/panel/icons'
import { ModelSelector } from '../components/agent/panel/ModelSelector'
import { Button } from '../components/ui/button'
import { AGENT_PROVIDER } from '../types/runtime'
import { Sprout } from '../views/onboarding/Artwork'
import { ComputerStep } from '../views/onboarding/setup/ComputerStep'
import { SetupScreen } from '../views/onboarding/setup/SetupChrome'
import { AddAgentDialog } from '../views/settings/AddAgentDialog'
import { ExecutionModePicker } from '../views/settings/ExecutionModePicker'

import { FirstChat } from './FirstChat'
import { NEW_TEAM } from './fixtures'
import { catalog } from './harnesses'
import { HarnessPanel } from './HarnessPanel'
import { FirstBot } from '../views/onboarding/setup/FirstBot'

import type { Bot } from './FirstChat'

import type { DesktopMode } from '../workspace-oauth'
import type { Status } from './harnesses'
import type { Settings, Step } from './settings'
import type { ReactNode } from 'react'

export function BotPreview({
  settings,
  go,
  fallback,
}: {
  settings: Settings
  go: (step: Step) => void
  fallback: ReactNode
}) {
  const [mode, setMode] = useState<DesktopMode>('client_only')
  const [adding, setAdding] = useState(false)
  const [states, setStates] = useState<Status[]>(() =>
    catalog.map((item) =>
      settings.runtimes === 'ready'
        ? 'Ready'
        : settings.runtimes === 'none'
          ? 'Install'
          : item.status,
    ),
  )
  const [modelOpen, setModelOpen] = useState(false)
  const [effort, setEffort] = useState('medium')
  const [choice, setChoice] = useState('')
  const [bot, setBot] = useState<Bot>()
  const local = settings.mode === 'desktop' && mode === 'full_local_runtime'
  const change = (at: number, value: Status) =>
    setStates((old) => old.map((s, i) => (i === at ? value : s)))

  useEffect(() => {
    const timers = states.flatMap((s, i) => {
      if (s === 'Installing' || s === 'Signing in' || s === 'Updating')
        return [setTimeout(() => change(i, s === 'Installing' ? 'Sign in' : 'Ready'), 900)]

      return []
    })

    return () => timers.forEach(clearTimeout)
  }, [states])
  if (settings.step === 'app') return bot ? <FirstChat bot={bot} /> : <>{fallback}</>
  const providers = catalog.filter((_, i) =>
    local ? states[i] === 'Ready' || states[i] === 'Update' : i < 2,
  )
  const options = providers.flatMap(({ id, models }) =>
    models.map((model) => ({ id, model, key: `gallery/${id}/${model}` })),
  )
  const selected = options.find((item) => item.key === choice) ?? options.at(0)
  const next = () => go('complete')

  return (
    <div
      className="sidebar-surface fixed inset-0 flex flex-col overflow-y-auto px-5 pb-7 pt-12 text-main"
      key={settings.step}
    >
      {settings.step === 'runtimes' ? (
        settings.mode === 'web' ? (
          <ComputerStep teamId={NEW_TEAM} onContinue={next} />
        ) : (
          <SetupScreen
            wide
            title="Where should your Bots run?"
            subtitle="You can change how this Mac connects in Settings → Computers."
            illustration={
              <div className="h-14">
                <Sprout />
              </div>
            }
            actions={
              <>
                <Button variant="ghost" onClick={() => setAdding(true)}>
                  Add computer
                </Button>
                <Button onClick={next}>
                  Continue <ArrowRight size={15} />
                </Button>
              </>
            }
          >
            <ExecutionModePicker
              onboarding
              value={mode}
              onValueChange={(nextMode) => {
                setMode(nextMode)
                setChoice('')
              }}
              disabled={false}
            />
            {local && <HarnessPanel statuses={states} change={change} />}
            {adding && (
              <AddAgentDialog
                teamId={NEW_TEAM}
                onClose={() => setAdding(false)}
                onAdded={() => {
                  setAdding(false)
                  next()
                }}
              />
            )}
          </SetupScreen>
        )
      ) : (
        <FirstBot
          connected={Boolean(selected)}
          onBack={() => go('runtimes')}
          onCreate={(draft) => {
            setBot({
              ...draft,
              model: selected ? `${selected.model} · ${AGENT_PROVIDER[selected.id].label}` : '',
            })
            go('app')
          }}
          picker={
            selected ? (
              <div className="gb-field gb-picker">
                <AgentProviderIcon provider={selected.id} className="size-5 shrink-0" />
                <ModelSelector
                  hero
                  disabled={false}
                  control={{
                    data: {
                      status: 'ready',
                      options: [
                        {
                          id: 'model',
                          name: 'Model',
                          kind: 'model',
                          currentValue: selected.key,
                          options: options.map(({ key, model, id }) => ({
                            value: key,
                            name: `${AGENT_PROVIDER[id].label} · ${local ? 'This Mac' : 'VPS'}/${model}`,
                          })),
                        },
                        {
                          id: 'effort',
                          name: 'Effort',
                          kind: 'effort',
                          currentValue: effort,
                          options: [
                            { value: 'low', name: 'Low' },
                            { value: 'medium', name: 'Medium' },
                            { value: 'high', name: 'High' },
                          ],
                        },
                      ],
                    },
                    loading: false,
                    slow: false,
                    saving: false,
                    error: undefined,
                    writeError: undefined,
                    queued: undefined,
                    open: modelOpen,
                    setOpen: setModelOpen,
                    refresh: () => {},
                    select: ({ configId, value }) => {
                      if (configId === 'model') setChoice(value)
                      if (configId === 'effort') setEffort(value)
                    },
                  }}
                />
              </div>
            ) : (
              <p className="mt-1 text-sm text-secondary">
                Go back to connect a harness or add a model later.
              </p>
            )
          }
        />
      )}
    </div>
  )
}
