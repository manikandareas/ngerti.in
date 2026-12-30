import { spawn, spawnSync } from 'node:child_process'
import path from 'node:path'

import { LOCAL_EXEC_OUTPUT_CAP } from '../../agent/local-exec.ts'
import { executable } from './agent-cli-apps.ts'
import { gitBash } from './shell-guard.ts'

export const projectPrefix = 'ngertiin-project-v1:'
export type ProjectRunner = (
  command: string,
  signal: AbortSignal,
) => Promise<{ stdout: string; stderr: string; exitCode: number }>

/** Versioned separately from one-shot exec and the interactive terminal. */
export function windowsProjects(root: string): ProjectRunner | undefined {
  if (process.platform !== 'win32' || !path.isAbsolute(root)) return
  const bash = gitBash()
  if (!bash) return
  const git = path.join(path.dirname(bash), 'git.exe')
  const openab = path.join(root, 'openab.exe')
  const program = path.join(root, 'project-host.mjs')
  if (!executable(git) || !executable(openab) || !executable(program)) return
  const env: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (
      /^(?:PATH|PATHEXT|WINDIR|SystemRoot|ProgramFiles(?:\(x86\))?|ProgramW6432|ProgramData|USERPROFILE|HOME|USERNAME|APPDATA|LOCALAPPDATA|TEMP|TMP|ComSpec|NODE_EXTRA_CA_CERTS)$/i.test(
        key,
      )
    )
      env[key] = value
  }
  env.NGERTIIN_PROJECT_GIT = git
  env.NGERTIIN_PROJECT_BASH = bash
  const options = { env, cwd: root, windowsHide: true }
  const probe = spawnSync(process.execPath, [program, '--probe'], {
    ...options,
    timeout: 8000,
    stdio: 'ignore',
  })
  if (probe.status !== 0) return
  return async (command, signal) => {
    if (!command.startsWith(projectPrefix) || command.length > 1024 * 1024)
      throw Error('Invalid project request')
    const input = command.slice(projectPrefix.length)
    if (!/^[A-Za-z0-9_-]+$/.test(input)) throw Error('Invalid project request')
    const request = JSON.parse(Buffer.from(input, 'base64url').toString('utf8'))
    // Only the receipt observer may leave a background job running after a
    // polling stream closes. Editor launches belong to the desktop session.
    const direct =
      request.op === 'background' || (request.op === 'file' && request.input?.action === 'open')
    return new Promise((resolve, reject) => {
      signal.throwIfAborted()
      const child = spawn(
        direct ? process.execPath : openab,
        direct ? [program, '--observe'] : ['--desktop-project'],
        {
          ...options,
          stdio: ['pipe', 'pipe', 'ignore'],
          timeout: 30000,
          signal,
        },
      )
      const output: Buffer[] = []
      let size = 0
      child.stdin.on('error', () => {})
      child.stdin.end(input)
      child.stdout.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > LOCAL_EXEC_OUTPUT_CAP) {
          child.kill()
          return
        }
        output.push(chunk)
      })
      child.on('error', reject)
      child.on('close', (code) => {
        if (size > LOCAL_EXEC_OUTPUT_CAP) {
          reject(Error('Project output too large'))
          return
        }
        resolve({ stdout: Buffer.concat(output).toString('utf8'), exitCode: code ?? 1, stderr: '' })
      })
    })
  }
}
