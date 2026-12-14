import clsx from 'clsx'
import { useState } from 'react'

import { checkOpening, openingDraft, workMode } from '../../app/workspace/code/workMode'
import { t } from '../../i18n'
import { newChatDraftKey, saveComposerDraft } from '../agent/panel/composerDrafts'
import { CircleDashed, Edit, Laptop, GitFork, X } from '../code/icons'
import { AppAlertDialog } from '../ui/alert-dialog'
import { Button } from '../ui/button'
import { IconButton } from '../ui/icon-button'
import { toast } from '../ui/toast'

import { ProjectMark } from './ProjectMark'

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
        const key = newChatDraftKey(teamId, `code:${draft.id}`)

        for (const id of [key, `stash:${key}`])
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
        select(`agent-session:${id}`)

        return
      }
      const result = await checkOpening(teamId, paneId, id)

      if (result === 'accepted') {
        select(`agent-session:${id}`)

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
      {!groups.term &&
        state.drafts.map((draft) => {
          if (filter && draft.projectId !== filter.id && (sessionId || draft.id !== state.draftId))
            return null
          const taskKey = draft.launching && `agent-session:${draft.launching}`

          if (taskKey && groups.byKey.get(taskKey)?.workspace?.projectId) return null
          const sending = draft.launching && openingDraft(teamId, draft.launching) === draft.id
          const project = byId.get(draft.projectId ?? '')
          const active = !sessionId && draft.id === state.draftId
          const preview = groups.drafts.get(`new:code:${draft.id}`)
          const title = draft.comparisonId
            ? t('Comparison')
            : sending
              ? preview || t('Sending…')
              : draft.launching
                ? t('Check delivery')
                : preview || (preview !== undefined ? t('Attachment') : t('New Task'))

          return (
            <div
              key={draft.id}
              data-task-reflow-key={taskKey || `draft:${draft.id}`}
              className={clsx(
                'group/draft relative shrink-0 rounded-md transition-colors duration-[var(--duration-quick)]',
                active ? 'bg-state-selected' : 'bg-status-warning/[0.055] hover:bg-state-hover',
              )}
            >
              <Button
                variant="plain"
                className="flex h-[4.875rem] w-full min-w-0 flex-col justify-center gap-0.5 rounded-md px-2.5 text-left"
                title={draftTitle(draft, groups)}
                aria-label={
                  `${t('Draft')} ${draft.number}` +
                  ` · ${project?.name ?? t('Choose a project')} · ${title}`
                }
                aria-current={active ? 'page' : undefined}
                onClick={() => void open(draft)}
              >
                <span className="flex h-5 w-full items-center gap-1.5 pr-6 text-xs text-tertiary">
                  {sending ? (
                    <span role="status" className="shrink-0 text-primary">
                      <CircleDashed size={14} className="motion-safe:animate-spin" />
                      <span className="sr-only">{t('Sending…')}</span>
                    </span>
                  ) : (
                    <Edit className="size-3.5 shrink-0 text-status-warning" />
                  )}
                  {project && <ProjectMark project={project} />}
                  <span className="truncate">{project?.name ?? t('Choose a project')}</span>
                </span>
                <span className="w-full truncate text-sm font-medium text-primary">{title}</span>
                <span className="flex h-4 w-full items-center gap-1.5 text-xs text-tertiary">
                  {project && <Laptop className="size-3.5 shrink-0" />}
                  <span className="truncate">
                    {project
                      ? groups.computerLabel(project.computer)
                      : `${t('Draft')} ${draft.number}`}
                  </span>
                  {draft.selection.mode !== 'root' && (
                    <GitFork className="ml-auto size-3.5 shrink-0" />
                  )}
                  {draft.bot && (
                    <span className="ml-auto truncate">
                      {groups.byKey.get(`agent-session:${draft.bot.id}`)?.title || t('Bot')}
                    </span>
                  )}
                </span>
              </Button>
              <div className="absolute right-1.5 top-1.5 opacity-0 transition-opacity group-hover/draft:opacity-100 group-focus-within/draft:opacity-100 [@media(hover:none)]:opacity-100">
                <IconButton
                  size="sm"
                  icon={<X />}
                  disabled={Boolean(draft.launching)}
                  label={draft.comparisonId ? t('Hide comparison') : t('Discard draft')}
                  onClick={() => {
                    if (draft.comparisonId || preferences.confirmDiscard === 'on')
                      setDiscardId(draft.id)
                    else discard(draft.id)
                  }}
                />
              </div>
            </div>
          )
        })}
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
    ? groups.byKey.get(`agent-session:${draft.bot.id}`)?.title || t('Bot')
    : t('Direct harness')

  return [project.name, groups.computerLabel(project.computer), location, runner].join(' · ')
}
