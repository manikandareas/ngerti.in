// `local_browser` drives the browser tabs inside the owner's Ngertiin Desktop
// workspace. It rides the same device tunnel and checks as `local_cua`; Desktop
// runs each action on the tab's own webContents, so no debugging port is opened
// and nothing outside those tabs is reachable.
import { getLocalActiveAgentRun, runChannels } from '@/lib/agent/run-admission'
import { getActiveAgentRunForSession } from '@/lib/agent/run-store'
import { toolError } from '@/lib/mcp/protocol'

import { createDeviceToolHandler } from './device-tool'
import { ACTIONS, definition, STEPS } from './local-browser-definition'
import { fillProblem, FillRefused, fillScriptFor, readSecret } from './local-browser-fill'

import type { PreviewToolContext, PreviewToolModule } from '../preview-tool-context'
import type { DeviceTool, DeviceToolDeps } from './device-tool'
import type { FillField, ReadSecret } from './local-browser-fill'

const KEYS =
  /^(Enter|Escape|Tab|Backspace|Delete|Home|End|PageUp|PageDown|Arrow(Left|Right|Up|Down))$/

type Step = { do: (typeof STEPS)[number]; ref?: string; value?: string }

type Args = {
  action: (typeof ACTIONS)[number]
  steps?: Step[]
  query?: string
  replay?: boolean
  tab?: number
  dx?: number
  dy?: number
  to?: { x: number; y: number }
  value?: string
  selector?: string
  point?: { x: number; y: number }
  url?: string
  script?: string
  fields?: FillField[]
  device?: string
}

/** The channels the conversation's running turn answers. */
async function turnChannels(ctx: PreviewToolContext): Promise<string[]> {
  const userId = ctx.conversationOwnerUserId ?? ctx.userId
  const run =
    getLocalActiveAgentRun(userId, ctx.sessionId) ??
    (await getActiveAgentRunForSession(userId, ctx.sessionId))

  return run ? runChannels({ userId, sessionId: ctx.sessionId, streamId: run.streamId }) : []
}

/** Why `act` cannot run its steps, checked before any of them reaches the page. */
function stepsProblem(steps: unknown): string | undefined {
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > 25)
    return 'steps is required: one to twenty-five {do, ref, value} entries.'
  for (const [index, raw] of steps.entries()) {
    const step = (raw ?? {}) as Partial<Record<keyof Step, unknown>>
    const at = `Step ${String(index + 1)}: `

    if (!STEPS.includes(step.do as Step['do'])) return `${at}do must be one of ${STEPS.join(', ')}.`
    if (
      step.ref === undefined
        ? !['press', 'scroll', 'wait'].includes(step.do as string)
        : typeof step.ref !== 'string' || !step.ref || step.ref.length > 512
    )
      return `${at}ref is required: a ref from the page lines, or a short CSS selector.`
    if (step.value !== undefined && (typeof step.value !== 'string' || step.value.length > 4096))
      return `${at}value must be text of at most 4096 characters.`
    if (['type', 'select'].includes(step.do as string) && step.value === undefined)
      return `${at}value is required.`
    if (step.do === 'wait' && !step.ref && !step.value) return `${at}value is required.`
    if (step.do === 'press' && !KEYS.test((step.value as string | undefined) ?? ''))
      return `${at}use a navigation or editing key.`
    if (step.do === 'scroll' && !/^-?\d{1,4}$/.test((step.value as string | undefined) ?? '0'))
      return `${at}value is the distance to scroll down, in pixels.`
  }

  return undefined
}

const browserTool = (channels: typeof turnChannels, fill?: string): DeviceTool => ({
  name: 'local_browser',
  label: 'local_browser',
  purpose: 'browser',
  invalid: (raw) => {
    const args = raw as Args

    if (args.replay !== undefined && (args.action !== 'open' || typeof args.replay !== 'boolean'))
      return 'Use replay only with open.'
    if (!ACTIONS.includes(args.action)) return `action must be one of: ${ACTIONS.join(', ')}.`
    if ((args.action === 'open' || args.action === 'navigate') && !args.url)
      return 'url is required.'
    const point = (p?: Args['point']) =>
      p && [p.x, p.y].every((v) => Number.isFinite(v) && v >= 0 && v <= 2560)

    if (
      ['move', 'hover', 'click', 'double_click', 'scroll', 'drag'].includes(args.action) &&
      (!args.selector || args.point !== undefined) &&
      !point(args.point)
    )
      return 'Provide viewport coordinates.'
    if (args.action === 'drag' && !point(args.to)) return 'Provide a drag destination.'
    if (
      args.action === 'scroll' &&
      ![args.dx ?? 0, args.dy ?? 0].every((n) => Number.isFinite(n) && Math.abs(n) <= 8192)
    )
      return 'Invalid scroll distance.'
    if (
      (args.selector !== undefined || ['select', 'wait', 'download'].includes(args.action)) &&
      (typeof args.selector !== 'string' || !args.selector || args.selector.length > 512)
    )
      return 'Provide a short CSS selector.'
    if (
      ['type', 'press', 'select'].includes(args.action) &&
      (typeof args.value !== 'string' ||
        (!args.value && !(args.action === 'type' && args.selector)) ||
        args.value.length > 4096)
    )
      return 'Provide a value.'
    if (args.action === 'press' && !KEYS.test(args.value ?? ''))
      return 'Use a navigation or editing key.'
    if (args.action === 'download' && (args.url !== undefined || args.script !== undefined))
      return 'Use the selector of an existing link on this tab.'
    if (args.action === 'act' && stepsProblem(args.steps)) return stepsProblem(args.steps)
    if (
      args.query !== undefined &&
      (typeof args.query !== 'string' ||
        args.query.length > 200 ||
        !['snapshot', 'read'].includes(args.action))
    )
      return 'Use query, a few words, only with snapshot or read.'
    if (args.action === 'eval' && !args.script?.trim()) return 'script is required.'
    if (args.action === 'fill' && fillProblem(args.fields)) return fillProblem(args.fields)
    const needsTab = args.action !== 'tabs' && args.action !== 'open'

    return needsTab && args.tab === undefined
      ? 'tab is required; list the open tabs with action "tabs".'
      : undefined
  },
  frame: async (raw, ctx) => {
    const args = raw as Args
    // A tab opens where it was asked for: the channel that woke this turn, when exactly one did.
    const asked = args.action === 'open' ? await channels(ctx) : []

    // The values travel in this page script only, after the call was shown and audited by its paths.
    if (args.action === 'fill')
      return {
        action: 'eval',
        privateFill: true,
        team: ctx.teamId,
        tab: args.tab,
        script: fill ?? '',
      }

    return {
      action: args.action,
      ...(args.replay ? { replay: true } : {}),
      ...(asked.length === 1 ? { dock: asked[0] } : {}),
      team: ctx.teamId,
      ...(args.point ? { point: { x: args.point.x, y: args.point.y } } : {}),
      ...(args.action === 'drag' ? { to: args.to } : {}),
      ...(args.action === 'scroll' ? { dx: args.dx ?? 0, dy: args.dy ?? 0 } : {}),
      ...(args.action === 'act' ? { steps: args.steps } : {}),
      ...(args.query ? { query: args.query } : {}),
      ...(args.selector ? { selector: args.selector } : {}),
      ...(args.value !== undefined ? { value: args.value } : {}),
      ...(args.tab !== undefined ? { tab: args.tab } : {}),
      ...(args.url ? { url: args.url } : {}),
      ...(args.script ? { script: args.script } : {}),
    }
  },
  audit: (raw) => {
    const args = raw as Args

    const tab = args.tab === undefined ? [] : [`tab=${String(args.tab)}`]

    // A fill is recorded by where it wrote and which file it read, never by what.
    if (args.action === 'fill')
      return [
        '[browser] fill',
        ...tab,
        ...(args.fields ?? []).map((field) => `${field.selector} <- ${field.path}`),
      ].join(' ')

    // Each step is recorded by what it did and where, as single actions are, never by what it typed.
    const steps = (args.steps ?? []).map((step) => [step.do, step.ref].filter(Boolean).join(' '))

    return ['[browser]', args.action, ...tab, args.url ?? args.script ?? steps.join('; ')]
      .join(' ')
      .trim()
  },
  errorReason: 'browser_error',
  noDevice:
    'No local device is usable in this conversation. Either none is selected in its credential selector, or the selected one is offline: Ngertiin Desktop must be open and signed in on it, with local exec allowed. list_credentials shows which.',
  unsupported:
    'The device disconnected or its Ngertiin Desktop does not support local_browser yet (update Ngertiin Desktop).',
})

export function createLocalBrowserHandler(
  ctx: PreviewToolContext,
  deps?: DeviceToolDeps,
  channels = turnChannels,
  read: ReadSecret = readSecret,
) {
  const plain = createDeviceToolHandler(ctx, browserTool(channels), deps)

  return async (args: Record<string, unknown>) => {
    // Anything else, and a fill its own checks refuse, takes the ordinary path.
    if (args.action !== 'fill' || browserTool(channels).invalid(args)) return plain(args)
    // Read first: a value that may not be filled fails the call before the device is asked for anything.
    const script = await fillScriptFor(ctx, args.fields as FillField[], read).catch(
      (error: unknown) => (error instanceof FillRefused ? toolError(error.message) : null),
    )

    if (typeof script !== 'string')
      return (
        script ??
        toolError(
          'Could not read a saved value from the runtime: the file may have expired or the path is not the one the card gave. Ask for the details again with request_user_decision.',
        )
      )

    return createDeviceToolHandler(ctx, browserTool(channels, script), deps)(args)
  }
}

export const localBrowserToolModule: PreviewToolModule = {
  definitions: [definition],
  handlers: (ctx) => ({ local_browser: createLocalBrowserHandler(ctx) }),
}
