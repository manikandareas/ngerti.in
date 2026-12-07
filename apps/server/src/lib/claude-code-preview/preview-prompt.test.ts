// Break the pre-existing routes/agent constants ↔ run-pump-helpers init-order
// cycle the composer's imports would otherwise trip (same as the sibling
// preview tests).
import '@/routes/agent'

import { describe, expect, test } from 'bun:test'

import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { useAgentDeviceStore } from '@/lib/test/doubles/agent-devices-store'

import { buildPreviewSystemPrompt, withPageContext } from './preview-prompt'

import type { AgentDevice } from '@/lib/agent/devices/store'

const devices: Record<string, Partial<AgentDevice>> = {
  box: { label: 'Box 1', box: {} as AgentDevice['box'] },
  mac: { label: 'MacBook' },
}

useAgentDeviceStore({
  getAgentDevice: async (_userId, deviceId) => (devices[deviceId] ?? null) as AgentDevice | null,
})

describe('buildPreviewSystemPrompt', () => {
  test('uses selected connections and native skills, with approval decisions for risky changes', async () => {
    const prompt = await buildPreviewSystemPrompt({
      userId: 'user-1',
      teamId: 'team-1',
      sessionId: 'conv-1',
      locale: 'en',
    })

    expect(prompt).toContain('installed in `.claude/skills`')
    expect(prompt).toContain('call `request_user_decision` with category `approval`')
    expect(prompt).not.toContain('ngertiin-plan')
    expect(prompt).toContain('connector_list')
    expect(prompt).toContain('connector_search_tools')
    expect(prompt).toContain('connector_execute')
    expect(prompt).not.toContain('native `ngertiin-dashboards` skill FIRST')
    expect(prompt).not.toContain('native `architecture-diagram` skill FIRST')
    expect(prompt).toContain('canonical Ngertiin REST APIs')
    expect(prompt).not.toContain('bound cost_dashboard_')
    expect(prompt).toContain('accepted by the ordinary `/teams/...` APIs')
    expect(prompt).not.toContain('skill_load')
  })

  test('preserves supplied turn context without injecting retired page context', async () => {
    const lead = await withPageContext('Earlier note', {
      diagramId: 'diagram-1',
      kubeContext: 'prod',
    })

    expect(lead).toBe('Earlier note')
    expect(await withPageContext(undefined, {})).toBeUndefined()
    expect(await withPageContext(undefined, { provider: 'codex', diagramId: 'd' })).toBeUndefined()
  })

  test('carries the shared sandbox rules and no Codex-only section', async () => {
    const prompt = await buildPreviewSystemPrompt({
      userId: 'user-1',
      teamId: 'team-1',
      sessionId: 'conv-1',
      locale: 'en',
    })

    expect(prompt).toContain('## Tool memory budgets')
    expect(prompt).toContain('the kernel kills one process rather than the whole container')
    expect(prompt).toContain('## Credential handling')
    expect(prompt).toContain('`~/.aws/credentials`')
    // A throwaway checkout goes with the conversation's home when it is archived (#3939).
    expect(prompt).toContain('Make a throwaway clone or worktree for this conversation under `~`')
    expect(prompt).toContain('## Memory scope')
    expect(prompt).toContain('always pass `scope` explicitly')
    expect(prompt).not.toContain('## Workspace')
    expect(prompt).not.toContain('This is the Codex runtime')
  })

  test('warns every runtime that background monitors do not survive it', async () => {
    const prompt = await buildPreviewSystemPrompt({
      userId: 'user-1',
      teamId: 'team-1',
      sessionId: 'conv-1',
      locale: 'en',
    })

    expect(prompt).toContain('## Background monitoring')
    expect(prompt).toContain('Nothing you leave running inside this process survives it')
    expect(prompt).toContain('does not register a durable monitor or future wakeup')
  })

  test('guides agents to prefer VPS headless browser and reserve local_cua/local_browser for Mac Device Bridge needs', async () => {
    const prompt = await buildPreviewSystemPrompt({
      userId: 'user-1',
      teamId: 'team-1',
      sessionId: 'conv-1',
      locale: 'en',
    })

    expect(prompt).toContain('Prefer the headless browser inside the VPS runtime')
    expect(prompt).toContain('local_cua')
    expect(prompt).toContain('user_local_stop')
  })
})

test('Codex receives native skill paths and its runtime identity', async () => {
  const prompt = await buildPreviewSystemPrompt({
    provider: 'codex',
    userId: 'user-1',
    teamId: 'team-1',
    sessionId: 'conv-1',
    locale: 'en',
  })

  expect(prompt).toContain('running as Codex')
  expect(prompt).toContain('installed in `.agents/skills`')
  expect(prompt).toContain('ngertiin-credentials')
  expect(prompt).toContain('## Approval before risky cloud changes')
  expect(prompt).not.toContain('Claude Code')
  expect(prompt).toContain('## Workspace')
  expect(prompt).toContain('This is the Codex runtime')
  expect(prompt).toContain('## Tool memory budgets')
  expect(prompt).toContain('## Credential handling')
  expect(prompt).toContain('## Memory scope')
  expect(prompt).toContain('## Background monitoring')
})

test('keeps the assembled prompt well inside the runtime prompt budget', async () => {
  const prompt = await buildPreviewSystemPrompt({
    provider: 'codex',
    userId: 'user-1',
    teamId: 'team-1',
    sessionId: 'conv-1',
    locale: 'en',
  })

  expect(prompt.length).toBeLessThan(120_000)
})

describe.each(['claude-code', 'codex'] as const)('%s tooling description', (provider) => {
  const build = () =>
    buildPreviewSystemPrompt({
      provider,
      userId: 'user-1',
      teamId: 'team-1',
      sessionId: 'conv-1',
      locale: 'en',
    })

  test('describes current connection discovery without retired Kubernetes setup or classic sandbox', async () => {
    const prompt = await build()

    expect(prompt).toContain('use list_credentials to refresh the authorized selection')
    expect(prompt).not.toContain('get_kubeconfig')
    expect(prompt).not.toContain('NO setup step')
    expect(prompt).not.toContain('Never run a kubeconfig-loading script')
    expect(prompt).not.toContain('injected into KUBECONFIG')
    expect(prompt).not.toContain('pre-authenticated')
    expect(prompt).not.toContain('Skill registry (authoritative)')
    expect(prompt).not.toContain('classic Ngertiin sandbox')
    expect(prompt).not.toContain('bash access')
  })

  test('requires selected app connections without legacy Zeabur instructions', async () => {
    const prompt = await build()

    expect(prompt).toContain('If a connection is needed but is not selected')
    expect(prompt).not.toContain('When no Zeabur provider is listed, do not use either of them.')
    expect(prompt).not.toContain('Do NOT use the `zeabur` CLI')
  })
})

for (const provider of ['claude-code', 'codex'] as const) {
  test(`${provider} distinguishes provider login from Ngertiin participants`, async () => {
    const prompt = await buildPreviewSystemPrompt({
      provider,
      userId: 'user-1',
      teamId: 'team-1',
      sessionId: 'conv-1',
      locale: 'en',
    })

    expect(prompt).toContain('Provider-supplied userEmail')
    expect(prompt).toContain('NOT the Ngertiin participant')
    expect(prompt).toContain('sender.email, when present, is the sender’s Ngertiin account email')
  })
}

test('a computer’s own agent is told it runs there, not in the team sandbox', async () => {
  const on = (deviceId: string) =>
    buildPreviewSystemPrompt({
      userId: 'user-1',
      teamId: 'team-1',
      sessionId: 'conv-1',
      locale: 'en',
      provider: 'codex',
      runtimeId: localRuntimeId({ userId: 'user-1', deviceId, provider: 'codex' }),
    })
  const box = await on('box')

  expect(box).toContain('running as Codex on Box 1, the computer this conversation runs on')
  expect(box).toContain('the `ngertiin-desktop` tools for this conversation’s own desktop')
  expect(box).toContain(
    'a page or website the user asks to open, or "a browser", goes to local_browser, the Ngertiin browser, shown to them with its show action',
  )
  expect(box).toContain(
    'use this desktop’s Web Browser launcher, with get_app_state and click and not the shell, only when they ask for this desktop',
  )
  expect(box).toContain("local_exec is for the user's other devices, only when they ask for one")
  expect(box).not.toContain('inside the team sandbox')
  expect(await on('mac')).not.toContain('ngertiin-desktop')
  // A runtime that is not a computer's, or one gone from the registry, keeps the sandbox line.
  expect(await on('gone')).toContain('inside the team sandbox')
})
