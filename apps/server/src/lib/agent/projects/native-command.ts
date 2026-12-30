import { windowsRoot } from './project-path'

// Only a negotiated project stream can carry these operations. The installed
// host executes fixed programs. Requests never contain a JavaScript program.
const prefix = 'ngertiin-project-v1:'
export const isNativeCommand = (command: string) => command.startsWith(prefix)
export function nativeCommand(op: string, data: Record<string, unknown> = {}) {
  return prefix + Buffer.from(JSON.stringify({ ...data, op })).toString('base64url')
}

export function hostCommand(
  path: string,
  posix: string,
  op: string,
  data: Record<string, unknown> = {},
) {
  return windowsRoot(path) ? nativeCommand(op, { ...data, path }) : posix
}

export const homeCommand = 'cd -- "$HOME" && pwd -P'
