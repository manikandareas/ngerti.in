import { t } from '../../i18n'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import { InputGroupInput } from '../ui/input-group'
import { Textarea } from '../ui/textarea'

import type { Project } from '../../lib/projectRegistry'

type Actions = NonNullable<Project['settings']['actions']>
const input = 'mt-1 w-full rounded border border-line-control bg-surface p-2 text-xs'

export function ProjectActionsEditor({
  actions,
  onChange,
  inline,
}: {
  inline?: boolean
  actions: Actions
  onChange: (actions: Actions) => void
}) {
  const replace = (index: number, patch: Partial<Actions[number]>) =>
    onChange(actions.map((action, i) => (i === index ? { ...action, ...patch } : action)))

  const fields = (
    <div className="mt-2 grid gap-2">
      <p className="text-xs text-tertiary">
        {t(
          'Only save commands you trust. Automatic actions run in the task checkout on the project computer.',
        )}
      </p>
      {actions.map((action, index) => (
        <div key={action.id} className="grid gap-2 rounded border border-line-control p-2">
          <label className="text-xs text-secondary">
            {t('Action name')}
            <InputGroupInput
              className={input}
              value={action.name}
              maxLength={200}
              onChange={(event) => replace(index, { name: event.target.value })}
            />
          </label>
          <label className="text-xs text-secondary">
            {t('Command')}
            <Textarea
              className="mt-1 font-mono"
              value={action.command}
              maxLength={8192}
              onChange={(event) => replace(index, { command: event.target.value })}
            />
          </label>
          <label className="flex items-center gap-2 text-xs text-secondary">
            <Checkbox
              checked={Boolean(action.runOnSetup)}
              onCheckedChange={(checked) => replace(index, { runOnSetup: checked })}
            />
            {t('Run when preparing a new worktree')}
          </label>
          <label className="flex items-center gap-2 text-xs text-secondary">
            <Checkbox
              checked={Boolean(action.runOnSettle)}
              onCheckedChange={(checked) => replace(index, { runOnSettle: checked })}
            />
            {t('Run when settling a task')}
          </label>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => onChange(actions.filter((item) => item.id !== action.id))}
          >
            {t('Remove action')}
          </Button>
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={actions.length >= 32}
        onClick={() => onChange([...actions, { id: crypto.randomUUID(), name: '', command: '' }])}
      >
        {t('Add action')}
      </Button>
    </div>
  )

  if (inline) return fields

  return (
    <details className="rounded-md border border-line-control p-2">
      <summary className="cursor-pointer text-xs font-medium text-main">
        {t('Project actions')} ({actions.length})
      </summary>
      {fields}
    </details>
  )
}
