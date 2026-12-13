import { newChatDraftKey, saveComposerDraft } from '../agent/panel/composerDrafts'
import { X } from '../code/icons'
import { useState } from 'react'
import { checkOpening, openingDraft, workMode } from '../../app/workspace/code/workMode'
import { t } from '../../i18n'
import { AppAlertDialog } from '../ui/alert-dialog'
import { toast } from '../ui/toast'
import type { TaskGroups } from './useCodeTaskGroups'
import type { CodeDraft } from '../../app/workspace/code/workMode'

export function CodeDraftList({ groups }: { groups: TaskGroups }) {
  const { teamId, paneId, select, sessionId } = groups.input
  const { preferences, state, byId, filter, patch } = groups
  const [discardId, setDiscardId] = useState<string>()
  const discardComparison = state.drafts.some(
    (draft) => draft.id === discardId && draft.comparisonId,
  )
  const discard = (idToDiscard: string) => {
    const current = workMode(teamId, paneId)

    if (current.drafts.some((row) => row.id === idToDiscard && row.launching)) return
    const remaining = current.drafts.filter((row) => row.id !== idToDiscard)

    patch({
      drafts: remaining,
      draftId: idToDiscard === current.draftId ? remaining[0]?.id : current.draftId,
    })
    const draft = current.drafts.find((row) => row.id === idToDiscard)

    if (draft) {
      const timer = window.setTimeout(() => {
        if (workMode(teamId, paneId).drafts.some((row) => row.id === draft.id)) return
        const key = newChatDraftKey(teamId, 'code:' + draft.id)

        for (const id of [key, 'stash:' + key])
          saveComposerDraft(id, { text: '', filePaths: [], folderPaths: [] })
      }, 5000)
      const until = Date.now() + 5000

      toast.success(draft.comparisonId ? t('Comparison hidden') : t('Draft discarded'), undefined, {
        timeoutMs: 5000,
        dedupe: false,
        action: {
          label: t('Undo'),
          onClick: () => {
            if (Date.now() > until) return
            window.clearTimeout(timer)
            const current = workMode(teamId, paneId)

            if (!current.drafts.some((row) => row.id === draft.id))
              patch({ drafts: [draft, ...current.drafts] })
          },
        },
      })
    }
    setDiscardId(undefined)
  }
  const open = async (draft: CodeDraft) => {
    if (draft.launching) {
      const id = draft.launching

      if (openingDraft(teamId, id)) {
        select('agent-session:' + id)

        return
      }
      const result = await checkOpening(teamId, paneId, id)

      if (result === 'accepted') {
        select('agent-session:' + id)

        return
      }
      if (result !== 'rejected') {
        toast.error(t('Could not confirm delivery. Reconnect before trying again.'))

        return
      }
    }
    patch({ draftId: draft.id, code: null })
    select('team.agent')
  }

  return (
    <>
      {state.drafts.map((draft) =>
        filter &&
        draft.projectId !== filter.id &&
        (sessionId || draft.id !== state.draftId) ? null : (
          <div key={draft.id} className="group flex items-center gap-1">
            <button
              type="button"
              className="min-w-0 flex-1 truncate rounded-lg px-2 py-1.5 text-left text-xs text-secondary hover:bg-state-hover aria-[current=page]:bg-state-selected aria-[current=page]:text-main"
              title={draftTitle(draft, groups)}
              aria-current={!sessionId && draft.id === state.draftId ? 'page' : undefined}
              onClick={() => void open(draft)}
            >
              {draft.comparisonId
                ? t('Comparison')
                : draft.launching
                  ? t('Check delivery')
                  : t('Draft')}{' '}
              {draft.number} · {byId.get(draft.projectId ?? '')?.name ?? t('Choose a project')}
              {draft.bot && (
                <> · {groups.byKey.get('agent-session:' + draft.bot.id)?.title || t('Bot')}</>
              )}
            </button>
            <button
              type="button"
              className="rounded-md p-1 text-tertiary opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-state-hover"
              disabled={!!draft.launching}
              aria-label={draft.comparisonId ? t('Hide comparison') : t('Discard draft')}
              onClick={() => {
                if (draft.comparisonId || preferences.confirmDiscard === 'on')
                  setDiscardId(draft.id)
                else discard(draft.id)
              }}
            >
              <X size={14} />
            </button>
          </div>
        ),
      )}
      {discardId && (
        <AppAlertDialog
          open
          title={discardComparison ? t('Hide comparison?') : t('Discard draft?')}
          description={
            discardComparison
              ? t(
                  'Keep all attempts and their files. You can compare the results from any attempt.',
                )
              : t('The unsent message and its attachments will be removed from this draft.')
          }
          confirmLabel={discardComparison ? t('Hide') : t('Discard')}
          onClose={() => setDiscardId(undefined)}
          onConfirm={() => discard(discardId)}
        />
      )}
    </>
  )
}

function draftTitle(draft: CodeDraft, groups: TaskGroups) {
  const project = groups.byId.get(draft.projectId ?? '')

  if (!project) return t('Choose a project')
  const checkout = draft.selection
  const location =
    checkout.mode === 'root'
      ? t('Current checkout')
      : checkout.mode === 'existing'
        ? checkout.path
        : (checkout.baseRef ?? t('New worktree'))
  const runner = draft.bot
    ? groups.byKey.get('agent-session:' + draft.bot.id)?.title || t('Bot')
    : t('Direct harness')

  return [project.name, groups.computerLabel(project.computer), location, runner].join(' · ')
}
