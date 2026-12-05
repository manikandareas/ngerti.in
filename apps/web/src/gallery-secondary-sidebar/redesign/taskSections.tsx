// Redesigned blocks only a Task's sidebar has. Each reads the same data the production summary
// sections do (ChatSummaryPanel.tsx); only how it is shown and handled is new.
import { clsx } from 'clsx'
import { ArrowUpRight, Download, Layers, SquareTerminal } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { trimDisplayBlock } from '../../components/agent/panel/toolPartUtils'
import { changeSubtitle, changeTitle } from '../../components/agent/summary/chatSummaryModel'
import { resourceStatus } from '../../components/sidebar/sessionResourcePresentation'
import { resourceStyle } from '../../components/sidebar/sessionResourceStyle'
import { toast } from '../../components/ui/toast'
import { TEAM } from '../fixtures'

import { kindOf } from './fileKinds'
import { Chevron, LiveDot, Row, Section } from './sections'

import type { SessionResource } from '../../api/session-resource-types'
import type { ShellEntry } from '../../components/agent/panel/shells'
import type { OutputFile, SubAgent } from '../../components/agent/summary/chatSummaryModel'

const SUB_STATE = { running: 'Running', waiting: 'Waiting for you', done: 'Done' } as const

/** Commands and sub-agents left running in the Task's runtime; a command opens to its output. */
export function BackgroundSection({ shells }: { shells: ShellEntry[] }) {
  const [openId, setOpenId] = useState<string | null>(null)

  if (!shells.length) return null

  return (
    <Section id="background" title="Running in the background" count={shells.length}>
      <ul>
        {shells.map((shell) => {
          if (shell.task)
            return (
              <Row
                key={shell.id}
                icon={<Layers />}
                title={shell.command}
                note="Background task · running"
              />
            )
          const expanded = openId === shell.id

          return (
            <Row
              key={shell.id}
              icon={<SquareTerminal />}
              title={trimDisplayBlock(shell.command) || shell.terminalId}
              note="Command · running"
              expanded={expanded}
              onClick={() => setOpenId(expanded ? null : shell.id)}
              end={<Chevron open={expanded} />}
            >
              {expanded && (
                <pre className="mx-2.5 mb-2.5 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-surface-sheet p-3 font-mono text-[11.5px] leading-[1.55] text-secondary selectable">
                  {trimDisplayBlock(shell.output) || 'No output yet.'}
                </pre>
              )}
            </Row>
          )
        })}
      </ul>
    </Section>
  )
}

/** Pull requests and issues this Task linked, each opening where it lives. */
export function LinkedSection({
  resources,
  onOpenLink,
}: {
  resources: SessionResource[]
  onOpenLink: (url: string) => void
}) {
  if (!resources.length) return null

  return (
    <Section id="linked" title="Pull requests & issues" count={resources.length}>
      <ul>
        {resources.map((resource) => {
          const { icon, color } = resourceStyle(resource)
          const status = resourceStatus(resource)

          return (
            <Row
              key={resource.id}
              icon={<span className={clsx('flex', color)}>{icon}</span>}
              title={changeTitle(resource)}
              note={`${changeSubtitle(resource)} · ${status.charAt(0).toUpperCase()}${status.slice(1)}`}
              onClick={() => onOpenLink(resource.url)}
              end={<ArrowUpRight className="size-4 shrink-0 text-tertiary" />}
            />
          )
        })}
      </ul>
    </Section>
  )
}

export function SubTasksSection({
  subAgents,
  onOpen,
}: {
  subAgents: SubAgent[]
  onOpen: (sessionId: string) => void
}) {
  if (!subAgents.length) return null

  return (
    <Section
      id="subtasks"
      title="Sub-tasks"
      count={subAgents.filter(({ state }) => state !== 'done').length}
    >
      <ul>
        {subAgents.map(({ conversation, state }) => (
          <Row
            key={conversation.sessionId}
            icon={
              <span className="relative">
                <AgentAvatar
                  agentId={conversation.sessionId}
                  avatar={conversation.avatar}
                  avatarBackground={conversation.avatarBackground}
                  provider={conversation.agentRuntime}
                  size={20}
                  showBadge={false}
                />
                {state === 'running' && <LiveDot live />}
              </span>
            }
            title={conversation.title || conversation.firstMessage || 'Untitled task'}
            note={SUB_STATE[state]}
            muted={state === 'done'}
            onClick={() => onOpen(conversation.sessionId)}
            end={<Chevron open={false} />}
          />
        ))}
      </ul>
    </Section>
  )
}

/** Files the agent handed over; a press saves one, as the card in the transcript does. */
export function OutputsSection({ sessionId, files }: { sessionId: string; files: OutputFile[] }) {
  if (!files.length) return null

  async function download({ groupId, fileId, fileName }: OutputFile) {
    try {
      const saved = await api.fileTransferDownloadOne({
        teamId: TEAM,
        sessionId,
        groupId,
        fileId,
        fileName,
      })

      if (saved.saved) toast.success('Saved', fileName)
    } catch (error) {
      toast.apiError('Download failed', error)
    }
  }

  return (
    <Section id="outputs" title="Outputs" count={files.length}>
      <ul>
        {files.map((file) => {
          const { Icon, label } = kindOf(file.fileName)

          return (
            <Row
              key={file.fileId}
              icon={<Icon />}
              title={file.fileName}
              note={label}
              onClick={() => void download(file)}
              end={<Download className="size-4 shrink-0 text-tertiary" />}
            />
          )
        })}
      </ul>
    </Section>
  )
}
