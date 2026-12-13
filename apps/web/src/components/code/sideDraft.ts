import {
  composerDraftKey,
  loadComposerDraft,
  saveComposerDraft,
} from '../agent/panel/composerDrafts'

export function addToSideDraft(teamId: string, sessionId: string, text: string) {
  const key = composerDraftKey(teamId, sessionId)
  const previous = loadComposerDraft(key) ?? { text: '', filePaths: [], folderPaths: [] }

  saveComposerDraft(key, {
    ...previous,
    text: [previous.text, text + '\n'].filter(Boolean).join('\n'),
  })
}
