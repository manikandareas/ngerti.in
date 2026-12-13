import { CircleDashed, Folder } from 'lucide-react'

import { t } from '../../i18n/index.ts'
import { projectName } from '../../lib/taskProjects.ts'

import type { Project } from '../../lib/projectRegistry.ts'
import type { Item } from './types'

const NO_PROJECT_KEY = 'project:none'
const projectKey = (path: string) => `project:${path}`

/**
 * Tasks under their projects: one row per project folds its tasks, newest
 * project first, and tasks in none follow under No project. With no project
 * at all the list stays as it was.
 */
export function withProjects(
  tasks: Item[],
  added: readonly string[],
  rowProps: (key: string, path: string | null, empty: boolean, project?: Project) => Partial<Item>,
  registered: readonly Project[] = [],
): Item[] {
  const registeredById = new Map(registered.map((project) => [project.id, project]))
  // A project that is not visible to this viewer must not reveal its private name.
  const keyOf = (task: Item) =>
    task.projectId
      ? registeredById.has(task.projectId)
        ? projectKey(task.projectId)
        : NO_PROJECT_KEY
      : task.projectPath
        ? projectKey(task.projectPath)
        : NO_PROJECT_KEY
  const active = registered.filter(
    (project) => !project.archivedAt || tasks.some((task) => task.projectId === project.id),
  )
  const paths = [
    ...new Set([
      ...tasks.flatMap((task) => (task.projectPath && !task.projectId ? [task.projectPath] : [])),
      ...added,
    ]),
  ]

  if (paths.length === 0 && active.length === 0) return tasks
  const tasksByKey = new Map(tasks.map((task) => [task.key, task]))
  // A sub-agent stays under its parent; every other task goes under its project.
  const nested = tasks.map((task) =>
    task.parentKey &&
    tasksByKey.has(task.parentKey) &&
    (!task.projectId || task.projectId === tasksByKey.get(task.parentKey)?.projectId)
      ? task
      : // Listed like any task, not counted as a finished sub-agent.
        {
          ...task,
          finished: false,
          parentKey: keyOf(task),
        },
  )
  // Only deprioritize settled/snoozed idle tasks; an unread or waiting task stays visible.
  const deferred = (task: Item) =>
    Number(
      Boolean(
        task.taskState === 'idle' &&
        !task.unread &&
        (task.projectOrganization?.settledAt ||
          (task.projectOrganization?.snoozedUntil &&
            Date.parse(task.projectOrganization.snoozedUntil) > Date.now())),
      ),
    )

  nested.sort((a, b) => deferred(a) - deferred(b))
  const row = (key: string, label: string, path: string | null, project?: Project): Item => ({
    key,
    label,
    icon: path ? Folder : CircleDashed,
    enabled: true,
    project: true,
    ...rowProps(key, path, !nested.some((task) => task.parentKey === key), project),
  })
  const loose = nested.some((task) => task.parentKey === NO_PROJECT_KEY)

  return [
    ...active.map((project) =>
      row(projectKey(project.id), project.name, project.rootPath, project),
    ),
    ...paths.map((path) => row(projectKey(path), projectName(path), path)),
    ...(loose ? [row(NO_PROJECT_KEY, t('No project'), null)] : []),
    ...nested,
  ]
}

/** Separate loose tasks from project trees without losing nested sub-tasks. */
export function splitProjectRows(items: Item[]) {
  const byKey = new Map(items.map((item) => [item.key, item]))
  const isProjectTask = (item: Item) => {
    const seen = new Set<string>()
    let row: Item | undefined = item

    while (row && !seen.has(row.key)) {
      if (row.project) return row.key !== NO_PROJECT_KEY
      seen.add(row.key)
      row = row.parentKey ? byKey.get(row.parentKey) : undefined
    }

    return false
  }

  return {
    tasks: items.filter((item) => item.key !== NO_PROJECT_KEY && !isProjectTask(item)),
    projects: items.filter(isProjectTask),
  }
}
