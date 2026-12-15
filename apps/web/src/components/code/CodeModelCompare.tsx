import { useState } from 'react'

import { useCodePreferences } from '../../app/workspace/code/codePreferences'
import { t } from '../../i18n'
import { useRuntimeModelConfig } from '../agent/panel/useRuntimeModelConfig'
import { Modal } from '../Modal'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import { InputGroupInput } from '../ui/input-group'
import { AppSelect } from '../ui/select'

import { GitCompare } from './icons'
import { account, matches } from './modelChoices'

import type { ComparisonProps } from './modelChoices'
import type { CodeHost } from '../../app/workspace/code/CodeContext'
import type { Choice } from '../../lib/projectAttempts'
import type { RuntimeInstance } from '../../types/runtime'

function ModelChoices({
  teamId,
  runtime,
  choices,
  setChoices,
}: {
  teamId: string
  runtime: RuntimeInstance
  choices: Choice[]
  setChoices: (choices: Choice[]) => void
}) {
  const runtimeId = runtime.apiKeyOf?.runtimeId ?? runtime.id
  const control = useRuntimeModelConfig(
    teamId,
    runtimeId,
    {},
    () => {},
    runtime.apiKeyOf?.connectionId,
    runtime.local?.online,
  )
  const { favoriteModels } = useCodePreferences()
  const models =
    control.data?.options
      .find((option) => option.kind === 'model')
      ?.options.filter((option) => option.value !== 'default')
      .sort(
        (a, b) =>
          Number(favoriteModels.includes(b.value)) - Number(favoriteModels.includes(a.value)),
      ) ?? []
  const [text, setText] = useState('')

  if (control.loading) return <span role="status">{t('Loading models…')}</span>
  if (!models.length) return <span>{t('This connection has no reported model choices.')}</span>

  return (
    <div className="grid min-w-0 grid-cols-1 gap-1">
      {models.length > 10 && (
        <InputGroupInput
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="rounded-lg border border-line-control bg-surface px-2 py-1"
          placeholder={t('Filter models')}
        />
      )}
      <div className="max-h-64 overflow-auto">
        {models
          .filter((model) =>
            `${model.name} ${model.value}`.toLowerCase().includes(text.toLowerCase()),
          )
          .map((model) => {
            const selected = choices.find(
              (choice) =>
                matches(choice, runtime) && choice.initialSessionConfig.model === model.value,
            )

            return (
              <label
                key={model.value}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 hover:bg-state-hover"
              >
                <Checkbox
                  checked={Boolean(selected)}
                  disabled={!selected && choices.length >= 6}
                  onCheckedChange={(checked) =>
                    setChoices(
                      checked
                        ? [
                            ...choices,
                            {
                              agentRuntime: runtime.provider,
                              runtimeId,
                              providerConnectionId: runtime.apiKeyOf?.connectionId,
                              initialSessionConfig: { model: model.value },
                            },
                          ]
                        : choices.filter((row) => row !== selected),
                    )
                  }
                />
                <span className="min-w-0 truncate" title={model.value}>
                  {favoriteModels.includes(model.value) ? '★ ' : ''}
                  {model.name}
                </span>
              </label>
            )
          })}
      </div>
    </div>
  )
}
export function ComparePicker({
  teamId,
  options,
  draft,
  project,
  host,
  current,
}: ComparisonProps & { host: CodeHost; current?: string }) {
  const [open, setOpen] = useState(false)
  const [choices, setChoices] = useState<Choice[]>([])
  const [agentId, setAgentId] = useState('')
  const selected = draft.models ?? []
  const eligible = options.filter(
    (item) => item.status === 'active' && !item.starting && !item.notReady,
  )
  const runtime = eligible.find((item) => item.id === agentId)
  const valid =
    choices.length >= 2 && choices.every((row) => eligible.some((agent) => matches(row, agent)))

  if (project.repositoryRoot !== project.rootPath && !project.settings.repositoryFolders?.length)
    return null

  return (
    <>
      <Button
        variant="plain"
        type="button"
        className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-xs font-medium text-secondary hover:bg-state-hover hover:text-main"
        aria-label={t('Compare models')}
        title={
          selected.length
            ? selected.map((s) => s.initialSessionConfig.model).join(' · ')
            : t('Compare models')
        }
        onClick={() => {
          setOpen(true)
          setChoices(selected)
          setAgentId(eligible.find((item) => item.id === current)?.id ?? eligible[0]?.id ?? '')
        }}
      >
        <GitCompare size={16} />
        {Boolean(selected.length) && (
          <span>
            {t('Compare models')} · {selected.length}
          </span>
        )}
      </Button>
      {open && (
        <Modal open title={t('Compare models')} onClose={() => setOpen(false)} width={480}>
          <div className="grid min-w-0 grid-cols-1 gap-3 p-4 text-sm text-secondary">
            <p>
              {t(
                'Choose 2–6 models across connections. Each task starts in its own worktree from the same commit. You will review the cost and base before sending.',
              )}
            </p>
            <label className="grid gap-1">
              {t('Connection')}
              <AppSelect
                ariaLabel={t('Connection')}
                value={agentId}
                onValueChange={setAgentId}
                options={eligible.map((item) => ({ value: item.id, label: account(item) }))}
              />
            </label>
            {runtime ? (
              <ModelChoices
                key={agentId}
                teamId={teamId}
                runtime={runtime}
                choices={choices}
                setChoices={setChoices}
              />
            ) : (
              t('Connect a runtime on the project computer first.')
            )}
            {choices.map((row, i) => {
              const choice = eligible.find((item) => matches(row, item))

              return (
                <Button
                  variant="plain"
                  key={i}
                  className="flex justify-between gap-2 text-left text-xs"
                  onClick={() => setChoices(choices.filter((other) => other !== row))}
                >
                  <span className="truncate">
                    {row.initialSessionConfig.model} · {choice ? account(choice) : t('Unavailable')}
                  </span>
                  {t('Remove')}
                </Button>
              )
            })}
            <div className="flex flex-wrap justify-end gap-2">
              {Boolean(selected.length) && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    host.chooseDraft({ ...draft, models: undefined })
                    setOpen(false)
                  }}
                >
                  {t('Use one model')}
                </Button>
              )}
              <Button size="sm" variant="secondary" onClick={() => setOpen(false)}>
                {t('Cancel')}
              </Button>
              <Button
                size="sm"
                disabled={!valid}
                onClick={() => {
                  host.chooseDraft({
                    ...draft,
                    models: choices,
                    inheritCheckout: undefined,
                    selection:
                      draft.selection.mode === 'worktree' ? draft.selection : { mode: 'worktree' },
                  })
                  setOpen(false)
                }}
              >
                {t('Use selected models')} · {choices.length}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
