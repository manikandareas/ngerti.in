import { accountScoped } from '../../accountStorage'
import { t } from '../../../i18n'
import { toast } from '../../../components/ui/toast'
import {
  composerDraftKey,
  loadComposerDraft,
  saveComposerDraft,
} from '../../../components/agent/panel/composerDrafts'

export const taskMentionTargets = new WeakMap<Element, (key: string) => void>()
export const taskFileTargets = new WeakMap<Element, (files: Promise<string[]>) => void>()
const editors = new Map<string, (paths: string[]) => void>()

export function taskDropKey(teamId: string, paneId: string, sessionId: string) {
  return accountScoped(JSON.stringify([teamId, paneId, sessionId]))
}

// Store the files before switching. A loading composer can be replaced as the
// transcript arrives, and must not consume a different Task's pending drop.
export async function dropOnTask(
  teamId: string,
  paneId: string,
  sessionId: string,
  files: Promise<string[]>,
) {
  const key = taskDropKey(teamId, paneId, sessionId)

  try {
    const paths = await files

    if (!paths.length || key !== taskDropKey(teamId, paneId, sessionId)) return false
    const receive = editors.get(key)

    if (receive) receive(paths)
    else {
      const draftKey = composerDraftKey(teamId, sessionId)
      const previous = loadComposerDraft(draftKey) ?? { text: '', filePaths: [], folderPaths: [] }
      const filePaths = Array.from(new Set([...previous.filePaths, ...paths]))
      const folderPaths = Array.from(
        new Set([
          ...previous.folderPaths,
          ...paths.filter((path) => path.startsWith('workspace-folders/')),
        ]),
      )

      saveComposerDraft(draftKey, { ...previous, filePaths, folderPaths })
      const saved = loadComposerDraft(draftKey)

      if (!paths.every((path) => saved?.filePaths.includes(path))) {
        toast.error(t('Open the task before attaching files.'))

        return false
      }
    }

    return true
  } catch (error) {
    toast.apiError(t('Could not attach files'), error)

    return false
  }
}

export function receiveTaskFiles(key: string, attach: (paths: string[]) => void) {
  editors.set(key, attach)

  return () => {
    if (editors.get(key) === attach) editors.delete(key)
  }
}
