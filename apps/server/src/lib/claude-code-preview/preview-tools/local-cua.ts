// Existing Codex hosts and bounded desktop actions have distinct contracts.
// Only the Codex plug-in accepts a JavaScript program.
import { nativeAction } from './native-control'
import { createDeviceToolHandler } from './device-tool'

import type { PreviewToolContext, PreviewToolModule } from '../preview-tool-context'
import type { DeviceTool, DeviceToolDeps } from './device-tool'

export type LocalCuaDeps = DeviceToolDeps

type Args = { code: string; title?: string; timeout_ms?: number; device?: string }

const cuaTool: DeviceTool = {
  name: 'local_cua',
  label: 'Computer Use',
  purpose: 'cua',
  invalid: (raw) => {
    if (raw.native !== undefined) {
      if (
        raw.code !== undefined ||
        raw.timeout_ms !== undefined ||
        !nativeAction.safeParse(raw.native).success
      )
        return 'Provide only an exact application executable and a supported native action. Never send a password.'
      return
    }
    const { code } = raw as Args

    return typeof code === 'string' && code.trim() ? undefined : 'code is required.'
  },
  frame: (raw) => {
    if (raw.native !== undefined) return { native: nativeAction.parse(raw.native) }
    const args = raw as Args

    return {
      code: args.code,
      ...(args.title ? { title: args.title } : {}),
      ...(args.timeout_ms ? { timeoutMs: args.timeout_ms } : {}),
    }
  },
  audit: (args) =>
    args.native
      ? `[computer-use] ${nativeAction.parse(args.native).action}`
      : '[computer-use] Codex',
  errorReason: 'computer_use_error',
  noDevice:
    'Connect your computer in Device Bridge or Full Local, and check the emergency shortcut in Settings.',
  unsupported:
    'Computer Use is unavailable for this action on the selected computer. Check the host platform, active desktop and stop shortcut.',
}

const definition = {
  name: 'local_cua',
  description:
    'Control an application on the selected computer. On Windows and Ubuntu supply native with the exact executable name, for example notepad.exe or gnome-text-editor. ' +
    'Use inspect for visible controls, read for focused plain text, type to replace the focused editable text, or click with the exact accessible button name. These actions require local consent and the approved window in front. Never send passwords or other credentials. ' +
    'On a Mac use only code with the Codex App cua_repl. Start with one entry call such as await cua.getState() or let app = await cua.getApp("Finder"). Its bindings survive short pauses in this conversation. ' +
    'Use local_browser for interactive websites. After a local stop, wait until the user asks to resume.',
  inputSchema: {
    type: 'object',
    properties: {
      code: {
        type: 'string',
        description: 'Only for a Mac running the Codex Computer Use plug-in.',
      },
      native: {
        type: 'object',
        properties: {
          app: {
            type: 'string',
            maxLength: 100,
            description: 'Executable basename without a path.',
          },
          action: { type: 'string', enum: ['inspect', 'read', 'type', 'click'] },
          text: {
            type: 'string',
            maxLength: 2048,
            description: 'Only for type. Replaces focused text.',
          },
          button: {
            type: 'string',
            maxLength: 120,
            description: 'Only for click. Exact visible button name.',
          },
        },
        required: ['app', 'action'],
        additionalProperties: false,
      },
      title: {
        type: 'string',
        maxLength: 80,
        description: 'Short description of the operation.',
      },
      timeout_ms: {
        type: 'integer',
        minimum: 1,
        description: 'Execution timeout; defaults to 30000.',
      },
      device: {
        type: 'string',
        description:
          'deviceId to run on. Omit it when only one device is available; otherwise the error lists the current device ids.',
      },
    },
    oneOf: [{ required: ['code'] }, { required: ['native'] }],
    additionalProperties: false,
  },
}

export function createLocalCuaHandler(ctx: PreviewToolContext, deps?: LocalCuaDeps) {
  return createDeviceToolHandler(ctx, cuaTool, deps)
}

export const localCuaToolModule: PreviewToolModule = {
  definitions: [definition],
  handlers: (ctx) => ({ local_cua: createLocalCuaHandler(ctx) }),
}
