import { useState } from 'react'
import {
  bindingConflict,
  bindingHint,
  codeCombo,
  codeCommands,
  defaultBindings,
  saveCodeBindings,
  useCodeBindings,
} from '../../app/workspace/code/codeBindings'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { isMac } from '../../lib/platform'
import { SettingsGroup, SettingsRow } from './shared'
import type { CodeCommand } from '../../app/workspace/code/codeBindings'

export function KeyboardSettings() {
  const bindings = useCodeBindings()
  const [capture, setCapture] = useState<CodeCommand>()
  const [error, setError] = useState('')
  const [more, setMore] = useState(false)
  const change = (id: CodeCommand, key: string) => {
    const conflict = bindingConflict(id, key, bindings)

    if (conflict) {
      setError(t('Already used by {command}', { command: conflict }))

      return
    }
    saveCodeBindings({ ...bindings, [id]: key })
    setCapture(undefined)
    setError('')
  }

  return (
    <SettingsGroup
      title={t('Keyboard shortcuts')}
      description={t(
        'Choose a key, then press a shortcut. Escape cancels. Delete removes the binding.',
      )}
      actions={
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            saveCodeBindings(defaultBindings)
            setCapture(undefined)
            setError('')
          }}
        >
          {t('Reset shortcuts')}
        </Button>
      }
    >
      {codeCommands
        .filter(([id]) => more || bindings[id] || capture === id || defaultBindings[id])
        .map(([id, label]) => (
          <SettingsRow label={label} key={id} description={'code.' + id}>
            <div className="grid justify-items-end gap-1" data-binding-editor>
              <button
                type="button"
                aria-label={t('Shortcut for {command}', { command: label })}
                aria-pressed={capture === id}
                className="min-w-24 rounded-md border border-line-control bg-surface px-3 py-1.5 text-xs text-main hover:bg-state-hover"
                onBlur={() => {
                  setCapture(undefined)
                  setError('')
                }}
                onClick={(e) => {
                  e.currentTarget.focus()
                  setCapture(id)
                  setError('')
                }}
                onKeyDown={(e) => {
                  if (id !== capture || e.key === 'Tab') return
                  e.preventDefault()
                  e.stopPropagation()
                  if (
                    e.nativeEvent.isComposing ||
                    e.repeat ||
                    ['Shift', 'Meta', 'Control', 'Alt'].includes(e.key)
                  )
                    return
                  if (e.key === 'Escape') {
                    setCapture(undefined)
                    setError('')

                    return
                  }
                  if (['Backspace', 'Delete'].includes(e.key)) {
                    change(id, '')

                    return
                  }
                  const key = codeCombo(e.nativeEvent)

                  if (!key) {
                    setError(
                      isMac
                        ? t('Use Command or Control with a letter.')
                        : t('Use Ctrl with a letter.'),
                    )

                    return
                  }
                  change(id, key)
                }}
              >
                {capture === id ? t('Press keys…') : bindingHint(bindings[id])}
              </button>
              {capture === id && error && (
                <span role="alert" className="text-xs text-status-warning">
                  {error}
                </span>
              )}
            </div>
          </SettingsRow>
        ))}
      <button
        className="p-3 text-left text-xs text-secondary hover:underline"
        onClick={() => setMore(!more)}
      >
        {more ? t('Show fewer') : t('Show unassigned commands')}
      </button>
    </SettingsGroup>
  )
}
