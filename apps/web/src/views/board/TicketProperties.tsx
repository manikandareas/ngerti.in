import { Bot, ExternalLink, FileText, FolderGit2, UserRound } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { t } from '../../i18n'

import { BotFace, CategoryIcon, PriorityBars } from './icons'
import { botOptions, priorityOptions, projectOptions, statusOptions } from './options'
import { PropertyMenu } from './PropertyMenu'
import { RunAction } from './TicketRunAction'
import { formatShortDate, PRIORITY_OPTIONS } from './types'

import type { BoardBotOption, BoardCardItem, BoardColumnItem, BoardProjectOption } from './types'
import type { ReactNode } from 'react'

const ICON = 'h-3.5 w-3.5'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 text-[12.5px] font-medium text-tertiary">{title}</h3>
      {children}
    </section>
  )
}

function BotValue({
  id,
  name,
  bots,
  empty,
  suffix,
}: {
  id: string | null
  name: string | null
  bots: BoardBotOption[]
  empty: string
  suffix?: string
}) {
  if (!name)
    return (
      <>
        <UserRound className={`${ICON} shrink-0 text-tertiary`} />
        <span className="truncate text-tertiary">{empty}</span>
      </>
    )

  return (
    <>
      <BotFace id={id} name={name} bots={bots} size="xs" />
      <span className="truncate">{name}</span>
      {suffix && <span className="shrink-0 text-tertiary">{suffix}</span>}
    </>
  )
}

function TaskLink({
  label,
  canOpen,
  onOpen,
}: {
  label: string
  canOpen?: boolean
  onOpen: () => void
}) {
  return (
    <button
      type="button"
      disabled={!canOpen}
      onClick={onOpen}
      title={canOpen ? undefined : t('Only its owner can open this Task')}
      className="-mx-2 flex h-8 w-[calc(100%+16px)] items-center gap-2.5 rounded-md px-2 text-left text-[13px] text-primary transition-colors hover:bg-state-hover disabled:cursor-not-allowed disabled:text-tertiary disabled:hover:bg-transparent"
    >
      <Bot className={`${ICON} text-tertiary`} />
      <span className="flex-1 truncate">{label}</span>
      {canOpen && <ExternalLink className={`${ICON} text-tertiary`} />}
    </button>
  )
}

/** The ticket's right rail: properties, project, run state and its Tasks. */
export function TicketProperties({
  card,
  columns,
  bots,
  projects,
  busy,
  onPatch,
  onMove,
  onCommand,
  onOpenConversation,
}: {
  card: BoardCardItem
  columns: BoardColumnItem[]
  bots: BoardBotOption[]
  projects: BoardProjectOption[]
  busy: boolean
  onPatch: (body: Record<string, unknown>) => Promise<boolean>
  onMove: (columnId: string) => void
  onCommand: (command: 'start' | 'stop' | 'resume', information?: string) => void
  onOpenConversation: (sessionId: string) => void
}) {
  const [artifactDraft, setArtifactDraft] = useState(card.required_artifact_name ?? '')
  const artifactFocused = useRef(false)
  const serverArtifact = card.required_artifact_name ?? ''

  useEffect(() => {
    if (!artifactFocused.current) setArtifactDraft(serverArtifact)
  }, [serverArtifact])

  const column = columns.find((c) => c.id === card.column_id)
  const project = projects.find((p) => p.id === card.project_id)
  // Swapping the Bot mid-run would orphan the run; the server refuses it too.
  const running = card.run_status === 'running' || card.run_status === 'cancel_requested'

  return (
    <aside className="space-y-7 @3xl:sticky @3xl:top-6 @3xl:max-h-[calc(100vh-7rem)] @3xl:self-start @3xl:-mx-2 @3xl:overflow-y-auto @3xl:overflow-x-hidden @3xl:px-2 @3xl:pt-1 scrollbar-thin">
      <Section title={t('Properties')}>
        <PropertyMenu
          label={t('Status')}
          value={card.column_id}
          disabled={busy}
          onSelect={onMove}
          options={statusOptions(columns)}
          display={
            <>
              {column && <CategoryIcon category={column.category} />}
              <span className="truncate">{column?.name}</span>
            </>
          }
        />
        <PropertyMenu
          label={t('Priority')}
          value={card.priority}
          disabled={busy}
          onSelect={(priority) => void onPatch({ priority })}
          options={priorityOptions()}
          display={
            <>
              <PriorityBars priority={card.priority} />
              <span className={card.priority === 'none' ? 'truncate text-tertiary' : 'truncate'}>
                {t(PRIORITY_OPTIONS.find((p) => p.value === card.priority)?.label ?? '')}
              </span>
            </>
          }
        />
        <PropertyMenu
          label={t('Assignee')}
          value={card.assignee_agent_id ?? ''}
          disabled={busy || running}
          onSelect={(id) => void onPatch({ assignee_agent_id: id || null })}
          options={botOptions(bots, t('Unassigned'))}
          display={
            <BotValue
              id={card.assignee_agent_id}
              name={card.assignee_name}
              bots={bots}
              empty={t('Assign Bot')}
            />
          }
        />
        <PropertyMenu
          label={t('Reviewer')}
          value={card.reviewer_agent_id ?? ''}
          disabled={busy || running}
          onSelect={(id) => void onPatch({ reviewer_agent_id: id || null })}
          options={botOptions(bots, t('No review'), card.assignee_agent_id)}
          display={
            <BotValue
              id={card.reviewer_agent_id}
              name={card.reviewer_name}
              bots={bots}
              empty={t('Add reviewer')}
              suffix={t('reviews')}
            />
          }
        />
      </Section>

      <Section title={t('Project')}>
        <PropertyMenu
          label={t('Project')}
          value={card.project_id ?? ''}
          disabled={busy}
          onSelect={(id) => void onPatch({ project_id: id || null })}
          options={projectOptions(projects)}
          display={
            <>
              <FolderGit2 className={`${ICON} shrink-0 text-tertiary`} />
              <span
                className={project ? 'truncate' : 'truncate text-tertiary'}
                title={project?.root_path}
              >
                {project?.name ?? t('Add to project')}
              </span>
            </>
          }
        />
        <label className="-mx-2 flex h-8 items-center gap-2.5 rounded-md px-2 hover:bg-state-hover focus-within:bg-state-hover">
          <FileText className={`${ICON} shrink-0 text-tertiary`} />
          <input
            value={artifactDraft}
            disabled={busy}
            maxLength={180}
            onFocus={() => {
              artifactFocused.current = true
            }}
            onChange={(e) => setArtifactDraft(e.target.value)}
            onBlur={() => {
              artifactFocused.current = false
              const next = artifactDraft.trim() || null

              if (next !== card.required_artifact_name) {
                void onPatch({ required_artifact_name: next }).then((ok) => {
                  if (!ok) setArtifactDraft(card.required_artifact_name ?? '')
                })
              } else {
                setArtifactDraft(card.required_artifact_name ?? '')
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') {
                setArtifactDraft(card.required_artifact_name ?? '')
                e.currentTarget.blur()
              }
            }}
            aria-label={t('Required output file')}
            placeholder={t('Require an output file')}
            className="min-w-0 flex-1 bg-transparent font-mono text-[12.5px] text-primary outline-none focus-visible:shadow-none placeholder:font-sans placeholder:text-[13px] placeholder:text-tertiary"
          />
        </label>
      </Section>

      <Section title={t('Execution')}>
        <RunAction card={card} busy={busy} onCommand={onCommand} />
        {(card.work_session_id || card.review_session_id) && (
          <div className="mt-2">
            {card.work_session_id && (
              <TaskLink
                label={t('Work Task')}
                canOpen={card.can_open_work_session}
                onOpen={() => card.work_session_id && onOpenConversation(card.work_session_id)}
              />
            )}
            {card.review_session_id && (
              <TaskLink
                label={t('Review Task')}
                canOpen={card.can_open_review_session}
                onOpen={() => card.review_session_id && onOpenConversation(card.review_session_id)}
              />
            )}
          </div>
        )}
      </Section>

      <p className="text-[12px] text-tertiary">
        {t('Created by {name} · {when}', {
          name: card.created_by_name,
          when: formatShortDate(card.created_at),
        })}
      </p>
    </aside>
  )
}
