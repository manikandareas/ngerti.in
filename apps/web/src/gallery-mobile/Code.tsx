// Code Tasks ordered by what a person can do about them from a phone.
import clsx from 'clsx'
import { BellOff, GitBranch, Play, Plus, SquareTerminal } from 'lucide-react'

import { AgentProviderIcon } from '../components/agent/panel/icons'

import { SwipeRow } from './gestures'
import { Heading, IconButton, Row, TabHeader } from './kit'
import { useApp } from './store'
import { hunks } from './workData'

import type { CodeTask } from './workData'

const Count = ({ task }: { task: CodeTask }) => (
  <span className="shrink-0 font-mono text-[13px] tabular-nums">
    <span className="text-success">+{task.add}</span>{' '}
    <span className="text-error">−{task.del}</span>
  </span>
)

function Ready({ task }: { task: CodeTask }) {
  const { push } = useApp()

  return (
    <button
      type="button"
      onClick={() => push('review', task.id)}
      className="m-press mx-4 mt-2 block w-[calc(100%-2rem)] overflow-hidden rounded-[24px] bg-surface-raised text-left shadow-[0_1px_2px_rgba(0,0,0,0.06),0_10px_30px_-12px_rgba(0,0,0,0.18)]"
    >
      <span
        className="block bg-[#16151d] px-5 py-4 font-mono text-[13px] leading-[1.75]"
        aria-hidden
      >
        {hunks[0].lines.slice(1, 5).map((line) => (
          <span
            key={line.kind + String(line.no)}
            className={clsx(
              'block truncate',
              line.kind === '+' && 'text-[#7ee2a8]',
              line.kind === '-' && 'text-[#ff9a9f]',
              line.kind === ' ' && 'text-[#a5a1b8]',
            )}
          >
            {line.kind} {line.text}
          </span>
        ))}
      </span>
      <span className="block px-5 pb-4 pt-4">
        <span className="block text-[21px] font-semibold leading-snug text-primary">
          {task.title}
        </span>
        <span className="mt-2 flex items-center justify-between text-[15px] text-secondary">
          Baca {hunks.length} perubahan
          <Count task={task} />
        </span>
      </span>
    </button>
  )
}

export function Code() {
  const { code, push, setCodeStatus, notify, setSheet } = useApp()
  const of = (status: CodeTask['status']) => code.filter((task) => task.status === status)
  const groups = [
    ['working', 'Sedang dikerjakan'],
    ['snoozed', 'Ditunda'],
    ['settled', 'Selesai'],
  ] as const

  return (
    <div className="flex h-full flex-col">
      <TabHeader title="Code">
        <IconButton
          icon={SquareTerminal}
          label="Terminal"
          onClick={() => push('terminal', 'mac')}
        />
        <IconButton
          icon={Plus}
          label="Task baru"
          onClick={() => setSheet({ name: 'compose', id: 'aria' })}
        />
      </TabHeader>
      <div className="m-scroll grow overflow-y-auto pb-[var(--m-clear)]">
        {of('review').map((task) => (
          <Ready key={task.id} task={task} />
        ))}
        {groups.map(([status, title]) => {
          const tasks = of(status)

          return (
            tasks.length > 0 && (
              <section key={status}>
                <Heading>{title}</Heading>
                {tasks.map((task) => (
                  <SwipeRow
                    key={task.id}
                    action={status === 'snoozed' ? 'Bangunkan' : 'Tunda'}
                    icon={status === 'snoozed' ? Play : BellOff}
                    onAction={() => {
                      const wake = status === 'snoozed'

                      setCodeStatus(
                        task.id,
                        wake ? 'working' : 'snoozed',
                        wake ? 'Melanjutkan' : 'Bangun lagi besok 09.00',
                      )
                      notify(wake ? 'Task dilanjutkan' : 'Ditunda sampai besok 09.00', () =>
                        setCodeStatus(task.id, status, task.note),
                      )
                    }}
                  >
                    <Row
                      lead={
                        <span className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-surface-sunken text-secondary">
                          <AgentProviderIcon provider={task.provider} width={20} height={20} />
                        </span>
                      }
                      title={task.title}
                      note={
                        <>
                          <span className="block">{task.note}</span>
                          <span className="mt-0.5 flex items-center gap-1.5 text-[13px]">
                            <GitBranch size={13} aria-hidden />
                            <span className="truncate font-mono">{task.branch}</span>
                          </span>
                        </>
                      }
                      end={<Count task={task} />}
                      onClick={() => push('review', task.id)}
                    />
                  </SwipeRow>
                ))}
              </section>
            )
          )
        })}
      </div>
    </div>
  )
}
