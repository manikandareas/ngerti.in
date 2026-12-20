import { t } from '../../i18n'
import { Button } from '../ui/button'

import type { BotImportPreview, BotImportSetup } from '../../api/bot-import-types'
import type { ReactNode } from 'react'

export function SetupReview({
  setup,
  selected,
  onSelect,
  children,
}: {
  setup: BotImportSetup
  selected: boolean
  onSelect: (value: boolean) => void
  children: ReactNode
}) {
  return (
    <section className="space-y-2 rounded-lg border border-line-control p-3">
      <label className="flex items-center gap-2 font-medium">
        <input
          type="checkbox"
          checked={selected}
          onChange={(event) => onSelect(event.target.checked)}
        />
        {setup.name}
      </label>
      {children}
      <details>
        <summary className="cursor-pointer text-secondary">
          {t('Instructions and memories')}
        </summary>
        <p className="whitespace-pre-wrap py-2">{setup.instructions}</p>
        {setup.memories.map((memory, index) => (
          <p key={index} className="text-secondary">
            • {memory}
          </p>
        ))}
      </details>
      {setup.schedules.map((routine) => (
        <p key={routine.key} className="text-secondary">
          {routine.name} ·{' '}
          {routine.schedule.kind === 'cron'
            ? routine.schedule.expression
            : `${routine.schedule.seconds}s — ${t('Requires manual setup')}`}{' '}
          · {routine.timeZone} · {routine.requestedEnabled ? t('Requested active') : t('Disabled')}
        </p>
      ))}
      {setup.manualTasks.map((task, index) => (
        <p key={index} className="text-status-warning">
          {t('Manual setup')}: {task.name} — {task.reason}
        </p>
      ))}
    </section>
  )
}

export function ImportItems({
  preview,
  botKeys,
  chatKeys,
  onOpen,
  onClose,
}: {
  preview: BotImportPreview
  botKeys: string[]
  chatKeys: string[]
  onOpen: (id: string) => void
  onClose: () => void
}) {
  return (
    <div className="max-h-[50vh] space-y-3 overflow-y-auto">
      {preview.items
        .filter((item) => (item.kind === 'bot' ? botKeys : chatKeys).includes(item.key))
        .map((item) => (
          <section
            key={`${item.kind}:${item.key}`}
            className="space-y-1 rounded-lg border border-line-control p-3"
          >
            <p className="font-medium">
              {
                preview.manifest[item.kind === 'bot' ? 'bots' : 'chats'].find(
                  (setup) => setup.key === item.key,
                )?.name
              }{' '}
              · {item.state === 'applied' ? t('Created') : t('Needs attention')}
            </p>
            {item.error && <p className="text-status-danger">{item.error}</p>}
            {item.warnings.map((warning, index) => (
              <p className="text-secondary" key={index}>
                {warning}
              </p>
            ))}
            {item.state === 'applied' && (
              <Button
                variant="ghost"
                onClick={() => {
                  onClose()
                  onOpen(item.privateChatId ?? item.sessionId)
                }}
              >
                {t('Open')}
              </Button>
            )}
          </section>
        ))}
    </div>
  )
}
