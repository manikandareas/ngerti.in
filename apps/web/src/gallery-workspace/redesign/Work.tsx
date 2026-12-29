import { ChevronRight, CircleCheck, CircleDashed, Columns3, Repeat2, Target } from 'lucide-react'

import { goal, routine, tasks, ticket } from '../sample'

import { muted, row } from './shared'

import type { Actions } from './shared'

type Task = (typeof tasks)[number]

function TaskIcon({ task }: { task: Task }) {
  if (task.id === 'board') return <Columns3 size={16} />

  return task.running ? (
    <CircleDashed className="text-status-success" size={17} />
  ) : (
    <CircleCheck size={17} />
  )
}

function taskStatus(task: Task) {
  if (task.running) return 'Berjalan'
  if (task.minutes >= 60) return `${String(Math.floor(task.minutes / 60))} jam lalu`

  return `${String(task.minutes)} mnt lalu`
}

export function Work({
  open,
  details = false,
  onlyRunning = false,
}: {
  open: Actions['open']
  details?: boolean
  onlyRunning?: boolean
}) {
  const items = [
    ...tasks,
    {
      id: 'board',
      title: ticket.title,
      message: `Papan tim · ${ticket.key}`,
      running: true,
      minutes: 0,
    },
  ]

  return (
    <ul className="-mx-3 divide-y divide-line-control/60">
      {items
        .filter((task) => !onlyRunning || task.running)
        .map((task) => (
          <li key={task.id}>
            <button className={row} onClick={() => open(task.id)}>
              <span className="shrink-0 text-tertiary">
                <TaskIcon task={task} />
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="truncate font-medium">{task.title}</span>
                {details && <span className={`${muted} truncate`}>{task.message}</span>}
              </span>
              <span className={`text-xs ${task.running ? 'text-status-success' : 'text-tertiary'}`}>
                {taskStatus(task)}
              </span>
              <ChevronRight size={14} className="text-tertiary group-hover:text-primary" />
            </button>
          </li>
        ))}
    </ul>
  )
}

export function Plan({ open }: Actions) {
  return (
    <div className="mt-2">
      <button className={row} onClick={() => open('goal')}>
        <Target className="shrink-0 text-tertiary" size={16} />
        <span>
          {goal.title}
          <span className={`${muted} mt-1 block`}>{goal.progress}</span>
        </span>
      </button>
      <button className={row} onClick={() => open('routine')}>
        <Repeat2 className="shrink-0 text-tertiary" size={16} />
        <span>
          {routine.name}
          <span className={`${muted} mt-1 block`}>Dalam 45 menit</span>
        </span>
      </button>
    </div>
  )
}
