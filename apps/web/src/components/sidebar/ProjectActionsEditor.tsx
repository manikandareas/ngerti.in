import { t } from '../../i18n'
import { Button } from '../ui/button'
import type { Project } from '../../lib/projectRegistry'

type Actions = NonNullable<Project['settings']['actions']>
const input = 'mt-1 w-full rounded border border-line-control bg-surface p-2 text-xs'

export function ProjectActionsEditor({
  actions,
  onChange,
}: {
  actions: Actions
  onChange: (actions: Actions) => void
}) {
  const replace = (index: number, patch: Partial<Actions[number]>) =>
    onChange(actions.map((action, i) => (i === index ? { ...action, ...patch } : action)))

  return (
    <details className="rounded-md border border-line-control p-2">
      <summary className="cursor-pointer text-xs font-medium text-main">
        {t('Project actions')} ({actions.length})
      </summary>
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
              <input
                className={input}
                value={action.name}
                maxLength={200}
                onChange={(event) => replace(index, { name: event.target.value })}
              />
            </label>
            <label className="text-xs text-secondary">
              {t('Command')}
              <textarea
                className={input + ' min-h-16 font-mono'}
                value={action.command}
                maxLength={8192}
                onChange={(event) => replace(index, { command: event.target.value })}
              />
            </label>
            <label className="flex items-center gap-2 text-xs text-secondary">
              <input
                type="checkbox"
                checked={Boolean(action.runOnSetup)}
                onChange={(event) => replace(index, { runOnSetup: event.target.checked })}
              />
              {t('Run when preparing a new worktree')}
            </label>
            <label className="flex items-center gap-2 text-xs text-secondary">
              <input
                type="checkbox"
                checked={Boolean(action.runOnSettle)}
                onChange={(event) => replace(index, { runOnSettle: event.target.checked })}
              />
              {t('Run when settling a task')}
            </label>
            <Button
              type="button"
              size="sm"
              onClick={() => onChange(actions.filter((item) => item.id !== action.id))}
            >
              {t('Remove action')}
            </Button>
          </div>
        ))}
        <Button
          type="button"
          size="sm"
          disabled={actions.length >= 32}
          onClick={() => onChange([...actions, { id: crypto.randomUUID(), name: '', command: '' }])}
        >
          {t('Add action')}
        </Button>
      </div>
    </details>
  )
}
