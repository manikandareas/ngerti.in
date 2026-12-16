import { useState } from 'react'

import { useCodeHost } from '../../app/workspace/code/CodeContext'
import { t } from '../../i18n'
import { gitPushTarget, parseGitBranch } from '../../lib/gitBranchLabel'
import { workspaceGit } from '../../lib/projectWorkspace'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import { toast } from '../ui/toast'

import { agentCommitPrompt } from './codeCommitPrompt'
import { CodeSheet, SheetLed } from './CodeSheet'
import { GitBranch, X } from './icons'
import { useGitAction } from './useGitAction'

import type { GitChange, WorkspaceBinding, WorkspaceGit } from '../../lib/projectWorkspace'

type Git = Extract<WorkspaceGit, { available: true }>

/** Five pixels split between added (green) and removed (red) lines, as a diffstat reads. */
function DiffBlocks({ added, removed }: { added: number; removed: number }) {
  const total = added + removed
  const green = total ? Math.round((5 * added) / total) : 0

  return (
    <span aria-hidden className="code-diff-blocks">
      {Array.from({ length: 5 }, (_, i) => (
        <i key={i} data-tone={!total ? 'none' : i < green ? 'add' : 'remove'} />
      ))}
    </span>
  )
}

function Counts({ added, removed }: { added: number; removed: number }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-2 font-mono text-[11.5px] tabular-nums">
      <span className="text-status-success">+{added.toLocaleString()}</span>
      <span className="text-status-danger">−{removed.toLocaleString()}</span>
      <DiffBlocks added={added} removed={removed} />
    </span>
  )
}

function FileLedger({
  all,
  chosen,
  counts,
  onChosen,
}: {
  all: string[]
  chosen: string[]
  counts: Map<string, GitChange>
  onChosen: (paths: string[]) => void
}) {
  const every = chosen.length === all.length

  return (
    <section className="grid gap-1.5" aria-label={t('Files')}>
      <div className="flex items-baseline justify-between px-1 text-xs">
        <span className="text-secondary">
          {t('{selected} of {total} files', { selected: chosen.length, total: all.length })}
        </span>
        <Button
          variant="plain"
          className="text-tertiary hover:text-main"
          onClick={() => onChosen(every ? [] : all)}
        >
          {every ? t('Select none') : t('Select all')}
        </Button>
      </div>
      <ul className="code-ledger scrollbar-thin">
        {all.map((path) => {
          const row = counts.get(path)
          const on = chosen.includes(path)
          const cut = path.lastIndexOf('/') + 1

          return (
            <li key={path}>
              <label className="code-ledger-row" data-off={!on || undefined} title={path}>
                <Checkbox
                  className="code-ledger-check"
                  checked={on}
                  onCheckedChange={(next) =>
                    onChosen(next ? [...chosen, path] : chosen.filter((p) => p !== path))
                  }
                />
                {/* Start-truncate the folder so the file name always shows. */}
                <span className="flex min-w-0 flex-1 font-mono text-xs">
                  <span className="min-w-0 truncate text-tertiary [direction:rtl]">
                    &lrm;{path.slice(0, cut)}&lrm;
                  </span>
                  <span className="shrink-0 text-main">{path.slice(cut)}</span>
                </span>
                {row?.added !== undefined && (
                  <Counts added={row.added} removed={row.removed ?? 0} />
                )}
              </label>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export function CodeCommitDialog({
  teamId,
  sessionId,
  binding,
  repository,
  folder,
  git,
  changes,
  push,
  onClose,
}: {
  teamId: string
  sessionId: string
  binding: WorkspaceBinding
  repository?: string
  folder: string
  git: Git
  changes?: GitChange[]
  push: boolean
  onClose: () => void
}) {
  const editor = useCodeHost()?.editor
  const { busy, run } = useGitAction(teamId, sessionId, binding, repository)
  const all = git.files.map((file) => file.path)
  const [chosen, setChosen] = useState(all)
  const [message, setMessage] = useState('')
  const [newBranch, setNewBranch] = useState<string | null>(null)
  const branch = parseGitBranch(git.branch).name
  const target = gitPushTarget(git.branch, git.remotes)
  const isDefault = git.defaultBranches?.some((row) => row.branch === branch)
  const counts = new Map(changes?.map((row) => [row.path, row]))
  const added = chosen.reduce((sum, path) => sum + (counts.get(path)?.added ?? 0), 0)
  const removed = chosen.reduce((sum, path) => sum + (counts.get(path)?.removed ?? 0), 0)
  const subset = chosen.length < all.length ? chosen : null
  const created = newBranch?.trim() ?? ''
  const canSubmit = chosen.length > 0 && (newBranch === null || created) && !busy

  const submit = async () => {
    if (!message.trim()) {
      const session = editor?.current

      if (
        session?.sessionId !== sessionId ||
        !session.send(agentCommitPrompt(subset, created, push))
      ) {
        toast.error(t('Could not reach this Task. Write a commit message instead.'))

        return
      }
      toast.info(t('This Task is writing the commit message.'))
      onClose()

      return
    }
    const committed = await run(
      {
        action: 'commit',
        message: message.trim(),
        ...(subset ? { paths: subset } : { all: true as const }),
        ...(created ? { newBranch: created } : {}),
      },
      git.revision,
      t('Committed'),
    )

    if (!committed) return
    onClose()
    if (!push || !target) return
    const next = await workspaceGit(teamId, sessionId, repository).catch(() => null)

    if (next?.available) {
      const pushTo = gitPushTarget(next.branch, next.remotes) ?? target

      await run({ action: pushTo.action, remote: pushTo.remote }, next.revision, t('Pushed'))
    }
  }

  return (
    <CodeSheet
      glyph="commit"
      title={t('Commit changes')}
      onClose={onClose}
      context={
        <>
          <span className="text-main">{folder}</span>
          <span aria-hidden>/</span>
          <GitBranch className="size-3.5" />
          <span className={newBranch === null ? 'text-main' : 'line-through'}>{branch}</span>
          {isDefault && newBranch === null && (
            <span className="code-sheet-note">
              <SheetLed tone="wait" />
              {t('Default branch')}
            </span>
          )}
        </>
      }
      summary={changes && <Counts added={added} removed={removed} />}
      actions={
        <>
          {newBranch === null && (
            <Button variant="ghost" size="sm" onClick={() => setNewBranch('')}>
              {t('Commit on new branch')}
            </Button>
          )}
          <Button size="sm" disabled={!canSubmit} onClick={() => void submit()}>
            {created
              ? t('Commit to {branch}', { branch: created })
              : push
                ? t('Commit & push')
                : t('Commit')}
          </Button>
        </>
      }
    >
      <label className="code-sheet-field">
        <span className="sr-only">{t('Commit message')}</span>
        <textarea
          autoFocus
          rows={2}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          placeholder={t('Summarize the change')}
          className="code-sheet-message"
        />
        <span className="code-sheet-hint">
          {t('Leave it empty and this Task writes the message.')}
        </span>
      </label>
      {newBranch !== null && (
        <div className="code-sheet-branch">
          <GitBranch className="size-4 shrink-0 text-tertiary" />
          <span className="shrink-0 text-tertiary">{branch} →</span>
          <input
            autoFocus
            value={newBranch}
            onChange={(event) => setNewBranch(event.target.value)}
            placeholder={t('new-branch-name')}
            aria-label={t('New branch name')}
            className="min-w-0 flex-1 bg-transparent font-mono text-[13px] text-main outline-none placeholder:text-tertiary"
          />
          <Button
            variant="plain"
            className="code-detail-icon size-6"
            aria-label={t('Keep the current branch')}
            onClick={() => setNewBranch(null)}
          >
            <X size={14} />
          </Button>
        </div>
      )}
      <FileLedger all={all} chosen={chosen} counts={counts} onChosen={setChosen} />
    </CodeSheet>
  )
}
