import assert from 'node:assert/strict'
import { test } from 'node:test'

import { nestItems } from './nest-items.ts'
import { splitProjectRows, withProjects } from './task-projects.ts'

import type { Item } from './types'

const task = (key: string, projectPath?: string, parentKey?: string): Item => ({
  key,
  label: key,
  enabled: true,
  ...(projectPath ? { projectPath } : {}),
  ...(parentKey ? { parentKey } : {}),
})
const shape = (items: Item[]) =>
  nestItems(items).map(({ item, depth }) => `${'  '.repeat(depth)}${item.label}`)

test('without a project, Tasks stay a flat list', () => {
  const tasks = [task('a'), task('b')]

  assert.equal(
    withProjects(tasks, [], () => ({})),
    tasks,
  )
})

test('tasks fold under their project, newest project first, and the rest under No project', () => {
  const items = withProjects(
    [
      task('fix', '/code/infra'),
      task('thread', '/code/infra', 'fix'),
      task('chat'),
      task('docs', '/code/site'),
    ],
    ['/code/empty', '/code/site'],
    () => ({}),
  )

  assert.deepEqual(shape(items), [
    'infra',
    '  fix',
    '    thread',
    'site',
    '  docs',
    'empty',
    'No project',
    '  chat',
  ])
})

test('an idle task stays listed under its project; an idle sub-agent leaves the list', () => {
  const idle = (item: Item): Item => ({ ...item, finished: true })
  const items = withProjects(
    [idle(task('fix', '/code/infra')), idle(task('thread', '/code/infra', 'fix'))],
    [],
    () => ({}),
  )

  assert.deepEqual(
    nestItems(items).map(({ item }) => item.label),
    ['infra', 'fix'],
  )
})

test('a project row knows whether it holds any task', () => {
  const empty: Record<string, boolean> = {}

  withProjects([task('fix', '/code/infra')], ['/code/empty'], (key, _path, isEmpty) => {
    empty[key] = isEmpty

    return {}
  })
  assert.deepEqual(empty, { 'project:/code/infra': false, 'project:/code/empty': true })
})

test('the unified sidebar keeps project descendants together and lists loose tasks once', () => {
  const rows = withProjects(
    [task('fix', '/code/infra'), task('thread', undefined, 'fix'), task('loose')],
    ['/code/empty'],
    () => ({}),
  )
  const { tasks, projects } = splitProjectRows(rows)

  assert.deepEqual(shape(tasks), ['loose'])
  assert.deepEqual(shape(projects), ['infra', '  fix', '    thread', 'empty'])
})

test('registered projects on different computers with identical paths stay separate', () => {
  const project = (id: string, name: string) => ({
    id,
    name,
    rootPath: '/code/site',
    repositoryRoot: '/code/site',
    computer: { ownerId: 'me', deviceId: id },
    settings: {},
    revision: 1,
    createdAt: '',
    updatedAt: '',
  })
  const rows = withProjects(
    [
      { ...task('one', '/code/site'), projectId: 'a' },
      { ...task('two', '/code/site'), projectId: 'b' },
    ],
    [],
    () => ({}),
    [project('a', 'MacBook'), project('b', 'Cloud')],
  )

  assert.deepEqual(shape(rows), ['MacBook', '  one', 'Cloud', '  two'])
})

test('an explicit different Project membership wins over a parent in another Project', () => {
  const makeProject = (id: string) => ({
    id,
    name: id,
    rootPath: '/code/' + id,
    repositoryRoot: '/code/' + id,
    computer: { ownerId: 'me', deviceId: 'mac' },
    settings: {},
    revision: 1,
    createdAt: '',
    updatedAt: '',
  })
  const rows = withProjects(
    [
      { ...task('parent'), projectId: 'a' },
      { ...task('child', undefined, 'parent'), projectId: 'b' },
    ],
    [],
    () => ({}),
    [makeProject('a'), makeProject('b')],
  )

  assert.deepEqual(shape(rows), ['a', '  parent', 'b', '  child'])
})
