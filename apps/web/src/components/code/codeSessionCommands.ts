import { useCodeHost } from '../../app/workspace/code/CodeContext'
import { t } from '../../i18n'
import { toast } from '../ui/toast'

import type { RuntimeExecution } from '../../lib/runtimeExecution'
import type { SlashCommand } from '../agent/panel/composerSlashCommands'
import type { RuntimeControl } from '../agent/panel/RuntimeSelector'

/**
 * Code session actions in the composer's `/` menu. Model, runtime and fork have
 * their own controls. A blocked action stays listed and says why when picked.
 */
export function useCodeSessionCommands(
  runtime: RuntimeControl | undefined,
  execution: RuntimeExecution | undefined,
  busy: boolean,
  readOnly: boolean,
): SlashCommand[] {
  const code = useCodeHost()
  const id = runtime?.value?.id
  const openHistory = code?.openHistory

  if (readOnly || !openHistory || !runtime?.sessionId || !id || !runtime.onSelect) return []
  const select = runtime.onSelect
  const pending = busy || runtime.selectDisabled || execution?.requestPending
  const guarded = (run: () => void) => () => {
    if (pending) toast.info(t('Finish the current turn and any queued work before switching.'))
    else run()
  }

  return [
    {
      id: 'restart',
      title: t('New session or restart'),
      description: t(
        'Keep the checkout and connection. Choose empty context or recent messages. Older turns remain visible.',
      ),
      run: guarded(openHistory),
    },
    {
      id: 'move',
      title: t('Move to another Project'),
      description: t(
        'Keep this link and connection on the same Computer. Files stay where they are.',
      ),
      run: guarded(() => select(id)),
    },
  ]
}
