// `local_browser` drives the browser tabs inside the owner's Ngertiin Desktop
// workspace. It rides the same device tunnel and checks as `local_cua`; Desktop
// runs each action on the tab's own webContents, so no debugging port is opened
// and nothing outside those tabs is reachable.
import { getLocalActiveAgentRun, runChannels } from '@/lib/agent/run-admission'
import { getActiveAgentRunForSession } from '@/lib/agent/run-store'
import { toolError } from '@/lib/mcp/protocol'

import { createDeviceToolHandler } from './device-tool'
import { fillProblem, FillRefused, fillScriptFor, readSecret } from './local-browser-fill'

import type { PreviewToolContext, PreviewToolModule } from '../preview-tool-context'
import type { DeviceTool, DeviceToolDeps } from './device-tool'
import type { FillField, ReadSecret } from './local-browser-fill'

const ACTIONS = [
  'tabs',
  'click',
  'double_click',
  'move',
  'hover',
  'scroll',
  'drag',
  'type',
  'press',
  'select',
  'snapshot',
  'wait',
  'back',
  'forward',
  'reload',
  'open',
  'navigate',
  'eval',
  'fill',
  'screenshot',
  'show',
  'close',
  'replay_start',
  'replay_stop',
  'record_start',
  'record_stop',
] as const

type Args = {
  action: (typeof ACTIONS)[number]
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
      (args.selector !== undefined || ['select', 'wait'].includes(args.action)) &&
      (typeof args.selector !== 'string' || !args.selector || args.selector.length > 512)
    )
      return 'Provide a short CSS selector.'
    if (
      ['type', 'press', 'select'].includes(args.action) &&
      (typeof args.value !== 'string' || !args.value || args.value.length > 4096)
    )
      return 'Provide a value.'
    if (
      args.action === 'press' &&
      !/^(Enter|Escape|Tab|Backspace|Delete|Home|End|PageUp|PageDown|Arrow(Left|Right|Up|Down))$/.test(
        args.value ?? '',
      )
    )
      return 'Use a navigation or editing key.'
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
      ...(args.selector ? { selector: args.selector } : {}),
      ...(args.value ? { value: args.value } : {}),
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

    return ['[browser]', args.action, ...tab, args.url ?? args.script ?? ''].join(' ').trim()
  },
  errorReason: 'browser_error',
  noDevice:
    'No local device is usable in this conversation. Either none is selected in its credential selector, or the selected one is offline: Ngertiin Desktop must be open and signed in on it, with local exec allowed. list_credentials shows which.',
  unsupported:
    'The device disconnected or its Ngertiin Desktop does not support local_browser yet (update Ngertiin Desktop).',
})

const definition = {
  name: 'local_browser',
  description:
    'Use this browser for interactive website testing on the selected runtime so the user can follow the live tab. Use it whenever the user asks to open a browser, a page or a website, also on a computer with its own desktop. ' +
    'For interactive tests use snapshot to find controls by accessible name. Pass the returned ref as selector for pointer actions (also accepts CSS, scrolls into view automatically). Use point for coordinates, then move, hover, click, double_click, drag (point to to), scroll (container selector or point and dx/dy), type (non-sensitive value), press (navigation key in value), select (CSS selector and option value), wait (visible CSS selector), back, forward or reload. Verify each change. Use real browser actions for interaction, including in recordings. Use eval only for inspection when snapshot is insufficient. Stop for user control and resume only after hand back. ' +
    'A site or app named by the user ("open up TikTok") means its official URL (https://www.tiktok.com); search the web if unsure, then open it in the same turn, never an empty tab. ' +
    'Never use this observable browser for login fields, verification codes, session credentials, or saved website logins. Use website_sign_in only for its supported task when available. Otherwise the owner signs in privately on a separate, unobserved device. ' +
    "Operate this conversation's browser tabs inside the user's Ngertiin Desktop (the in-app browser, not Chrome or Safari): open a page in a new tab, list the tabs this conversation opened, navigate, run JavaScript in a page, or take a screenshot. " +
    'A tab runs in the background in a hidden desktop-sized window (1440x900), so pages get their desktop layout and screenshots work while the user does other things. ' +
    'Live preview follows the active tab automatically where available. Use show to select an existing tab for viewing. Closing the preview leaves the page running. Use close to end a tab you no longer need. ' +
    'Start with action "open" (or "tabs"), then pass the returned tab id. ' +
    'eval runs `script` in the page as a user gesture and returns its JSON-serializable value (an awaited Promise for async code): use for inspection when snapshot is insufficient. ' +
    'A download in a tab is saved to Downloads/Ngertiin on the device with no save dialog, numbered instead of replacing a file there, up to 2 GB; the next tabs or eval result says "Downloaded: <path>" or how it failed. ' +
    "fill enters the user's own details, saved by a secure input card, into a page's inputs: pass `fields`, each with the CSS `selector` of an input and the `path` the card's answer gave for it. The values are read from those files and set on the page without passing through you or this conversation, and the result says only which selectors were filled. It enters them only on a page of the site the card named and refuses any other tab: navigate the tab to that site first. Use it for every such value instead of eval, never read the files, and do not read the filled inputs back from the page. " +
    'Only when the owner asks for a browser video, set replay=true on the first open or use replay_start on an existing tab. The recording follows browser actions across tabs in this run. Always call replay_stop on the last tab before replying or closing it, including after errors. In a bot DM use channel_post with the returned groupId in files. In a task the video appears automatically. Do not expose internal ids. Never use record_start for video. ' +
    "record_start captures the tab's network traffic (requests, responses, headers including cookies, bodies) until record_stop, which writes it as a HAR file on the device and returns its path with one line per request; read details from that file on the device. " +
    'When the user hands over a Code preview, tabs lists it with sharedPreview. Use only screenshot, click with point or same-origin navigate on it. Respect takeover immediately. ' +
    'Use this for the in-app browser; use local_cua for other apps.',
  inputSchema: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: [...ACTIONS] },
      replay: {
        type: 'boolean',
        description:
          'Only on open, only when the owner explicitly requested a video. Start Browser Replay from the first page.',
      },
      dx: { type: 'number' },
      dy: { type: 'number' },
      to: {
        type: 'object',
        properties: { x: { type: 'number' }, y: { type: 'number' } },
        required: ['x', 'y'],
        additionalProperties: false,
      },
      selector: { type: 'string', maxLength: 512 },
      value: { type: 'string', maxLength: 4096 },
      point: {
        type: 'object',
        properties: { x: { type: 'number', minimum: 0 }, y: { type: 'number', minimum: 0 } },
        required: ['x', 'y'],
        additionalProperties: false,
        description: 'Viewport pixel coordinates from snapshot or screenshot.',
      },
      tab: {
        type: 'integer',
        description:
          'Tab id from "open" or "tabs" in this conversation; required by every action except tabs and open.',
      },
      url: { type: 'string', description: 'http(s) URL for open and navigate.' },
      script: { type: 'string', description: 'JavaScript expression or IIFE for eval.' },
      fields: {
        type: 'array',
        description:
          'For non-login forms only: the inputs to set, each from a file a secure input card saved.',
        minItems: 1,
        maxItems: 12,
        items: {
          type: 'object',
          properties: {
            selector: { type: 'string', description: 'CSS selector of the input or select.' },
            path: {
              type: 'string',
              description: "The file path the card's answer gave for this value, unchanged.",
            },
          },
          required: ['selector', 'path'],
          additionalProperties: false,
        },
      },
      device: {
        type: 'string',
        description:
          "deviceId to run on. Omit it to use the user's own screen (their one selected device that is not a Ngertiin computer); otherwise the error lists the current device ids.",
      },
    },
    required: ['action'],
    additionalProperties: false,
  },
}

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
