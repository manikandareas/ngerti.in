import { useState } from 'react'

import { useCodeHost } from '../../app/workspace/code/CodeContext'
import { t } from '../../i18n'
import { Modal } from '../Modal'
import { Button } from '../ui/button'
import { IconButton } from '../ui/icon-button'

import { ArrowRightLeft, ChevronRight } from './icons'

import type { RuntimeExecution } from '../../lib/runtimeExecution'
import type { RuntimeControl } from '../agent/panel/RuntimeSelector'

type Action = { label: string; detail: string; run?(): void }

export function CodeSessionActions({
  runtime,
  execution,
  edit,
  models,
  choose,
  busy,
}: {
  runtime: RuntimeControl
  execution?: RuntimeExecution
  edit: () => void
  models?: () => void
  choose: () => void
  busy: boolean
}) {
  const code = useCodeHost()
  const [open, setOpen] = useState(false)
  const id = runtime.value?.id

  if (!code?.openHistory || !runtime.sessionId || !id || !runtime.onSelect) return null
  const pending = busy || runtime.selectDisabled || execution?.requestPending
  const resume = execution?.actions?.send && ['idle', 'dormant'].includes(execution.state)
  const available = runtime.options?.some(
    (row) => row.id !== id && row.status === 'active' && row.kind === 'local',
  )
  const actions: Action[] = [
    {
      label: t('Continue in this session'),
      detail: resume
        ? t('Return to the composer with the current runtime and checkout.')
        : t(
            'Could not confirm that the session resumed. Check the runtime connection and pending requests.',
          ),
      run: resume && !pending ? edit : undefined,
    },
    {
      label: t('Change model'),
      detail: models
        ? t('Review the models and settings offered on this connection.')
        : t('Model changes are unavailable in this session.'),
      run: !pending ? models : undefined,
    },
    {
      label: t('New session or restart'),
      detail: t(
        'Keep the checkout and connection. Choose empty context or recent messages. Older turns remain visible.',
      ),
      run: !pending ? code.openHistory : undefined,
    },
    {
      label: t('Fork task'),
      detail: t(
        'Copy recent messages into a separate Task. Choose whether to share files or use a separate checkout.',
      ),
      run: code.forkTask,
    },
    {
      label: t('Move to another Project'),
      detail: t('Keep this link and connection on the same Computer. Files stay where they are.'),
      run: !pending ? () => runtime.onSelect?.(id) : undefined,
    },
    {
      label: t('Change runtime or Computer'),
      detail: available
        ? t(
            'Choose a compatible runtime. Moving to another Computer requires a verified Project and checkout. Only recent messages carry over.',
          )
        : t('No other runtime is active. Check Computers in Settings.'),
      run: !pending && available ? choose : undefined,
    },
  ]

  return (
    <>
      <IconButton
        label={t('Session options')}
        icon={<ArrowRightLeft />}
        size="sm"
        onClick={() => setOpen(true)}
      />
      {open && (
        <Modal
          open
          onClose={() => setOpen(false)}
          title={t('Session options')}
          description={runtime.value?.label}
        >
          {pending && (
            <p role="status" className="px-5 pt-4 text-xs text-secondary">
              {t('Finish the current turn and any queued work before switching.')}
            </p>
          )}
          <div className="grid gap-1 p-3">
            {actions.map((item) => (
              <Button
                variant="plain"
                key={item.label}
                type="button"
                disabled={!item.run}
                className="flex items-center gap-3 rounded-lg p-2 text-left enabled:hover:bg-state-hover disabled:opacity-60"
                onClick={() => {
                  setOpen(false)
                  requestAnimationFrame(() => item.run?.())
                }}
              >
                <span className="grid flex-1 gap-1">
                  <span className="text-[13px] font-medium text-main">{item.label}</span>
                  <span className="text-xs text-secondary">{item.detail}</span>
                </span>
                {item.run && <ChevronRight className="size-4 shrink-0 text-tertiary" />}
              </Button>
            ))}
          </div>
        </Modal>
      )}
    </>
  )
}
