import { test, expect } from 'bun:test'
import {
  localRuntimeStatusSchema,
  supportsWindowsProjects,
} from '../devices/local-runtime/protocol'
import { deviceStreamRefusal } from '../devices/local-runtime/stream-refusal'
import { checkoutKey, overlaps } from './checkout-lease-store'
import { expectedWorkspaceInput } from './contracts'
import { inspectRootCommand, parseProjectRoot } from './host'
import { isNativeCommand } from './native-command'
import { projectParent } from './project-path'

const computer = { ownerId: 'user', deviceId: 'desktop' }
const checkout = (path: string) => ({
  computer,
  path,
  runtimeId: 'local',
  sessionId: 'test',
  repositoryRoot: null,
})
test('only ordinary absolute local drive paths can bind a Windows project', () => {
  const binding = expectedWorkspaceInput.parse({ computer, path: 'c:\\Unicode 日本\\Clone' })
  expect(binding.path).toBe('C:/Unicode 日本/Clone')
  expect(projectParent('C:/Projects')).toBe('C:/')
  expect(isNativeCommand(inspectRootCommand(binding.path))).toBe(true)
  expect(isNativeCommand(inspectRootCommand('/Volumes/Folder'))).toBe(false)
  expect(parseProjectRoot(binding.path + '\n\0' + binding.path + '\n\0').repositoryRoot).toBe(
    binding.path,
  )
  for (const path of [
    'C:relative',
    'C:/alias.',
    'C:/path:stream',
    'D:/a/../b',
    'D:/a/./b',
    'D:/con.txt',
    'C:/COM³',
    'C:/AUX .txt',
    '\\\\host\\share',
    '//host/share',
    '\\\\?\\C:\\Demo',
    '\\\\.\\C:\\Demo',
  ]) {
    expect(expectedWorkspaceInput.safeParse({ computer, path }).success).toBe(false)
  }
})
test('Windows leases fold drive spelling and protect parents without merging adjacent folders', () => {
  expect(checkoutKey(checkout('D:/Repo'))).toBe(checkoutKey(checkout('d:\\repo')))
  expect(overlaps(checkout('D:/'), checkout('d:/Repo'))).toBe(true)
  expect(overlaps(checkout('D:/repo'), checkout('d:/Repo/child'))).toBe(true)
  expect(overlaps(checkout('D:/repo'), checkout('D:/repo-2'))).toBe(false)
  expect(overlaps(checkout('/Repo'), checkout('/repo'))).toBe(false)
})
test('Windows projects require a live versioned Full Local host in addition to exec', () => {
  const target = {
    userId: 'user',
    actorId: 'user',
    teamId: 'team',
    deviceId: 'desktop',
    purpose: 'exec' as const,
    projectProtocol: 'windows-v1' as const,
  }
  const old = localRuntimeStatusSchema.parse({
    mode: 'full_runtime',
    agents: {},
    localExec: true,
    capabilities: ['exec'],
  })
  const current = localRuntimeStatusSchema.parse({ ...old, projectProtocol: 'windows-v1' })
  expect(supportsWindowsProjects(current)).toBe(true)
  expect(deviceStreamRefusal(current, target)).toBeFalsy()
  for (const status of [
    undefined,
    old,
    { ...current, mode: 'bridge' as const },
    { ...current, harnessHost: false },
    { ...current, capabilities: [] },
    { ...current, localExec: false },
  ]) {
    expect(supportsWindowsProjects(status)).toBe(false)
    expect(deviceStreamRefusal(status, target)).toBeTruthy()
  }
  expect(localRuntimeStatusSchema.safeParse({ ...old, projectProtocol: 'arbitrary' }).success).toBe(
    false,
  )
  expect(deviceStreamRefusal(old, { ...target, projectProtocol: undefined })).toBeFalsy()
})
