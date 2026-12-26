import { execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { lstat, mkdir, open, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

import { LocalDownloadStream } from './download-stream.ts'
import { LocalUploadStream } from './upload-stream.ts'

type Action = 'Upload' | 'Save' | 'Replace'
type Confirm = (
  action: Action,
  path: string,
  signal: AbortSignal,
) => Promise<'once' | 'folder' | null>

function macConfirm(bundle: string): Confirm {
  return (action, path, signal) =>
    new Promise((done) => {
      const child = execFile(
        join(bundle, 'mac-screen-host'),
        ['--confirm-transfer'],
        { signal, timeout: 90000 },
        (error, output) => {
          const choice = output.trim()
          done(!error && (choice === 'once' || choice === 'folder') ? choice : null)
        },
      )
      child.stdin?.on('error', () => done(null))
      child.stdin?.end(JSON.stringify({ action, path }))
    })
}

function denied(): never {
  throw Object.assign(new Error('File transfer not approved'), { code: 'transfer_denied' })
}

async function identity(path: string, directory = false) {
  const info = await lstat(path, { bigint: true }).catch((error) => {
    if (error.code === 'ENOENT' && !directory) return null
    throw error
  })
  if (!info) return null
  if (directory ? !info.isDirectory() : !info.isFile() || info.nlink !== 1n) denied()
  return directory ? `${info.dev}:${info.ino}` : `${info.dev}:${info.ino}:${info.ctimeNs}`
}

// Grants belong to one running Bridge. Never infer a grant from a server-supplied path.
export class BridgeFiles {
  private readonly shared = new Map<string, string>()
  private readonly confirm: Confirm
  private readonly downloads: string
  private prompting = false

  constructor(confirm: Confirm, home = homedir()) {
    this.confirm = confirm
    this.downloads = join(home, 'Downloads', 'Ngertiin')
  }

  async authorize(
    input: string,
    operation: 'Upload' | 'Save',
    overwrite: boolean,
    signal: AbortSignal,
  ) {
    signal.throwIfAborted()
    const path = resolve(input)
    const folder = dirname(path)
    if (/[\p{Cc}\p{Cf}]/u.test(path) || basename(path).startsWith('.ngertiin-download-')) denied()
    if (operation === 'Save' && folder === this.downloads) {
      if ((await realpath(dirname(folder))) !== dirname(folder)) denied()
      await mkdir(folder, { mode: 0o700 }).catch((error) => {
        if (error.code !== 'EEXIST') throw error
      })
    }
    if ((await realpath(folder)) !== folder) denied()
    const root = await identity(folder, true)
    if (!root) denied()
    const file = await identity(path)
    if (operation === 'Upload' && !file) denied()
    if (operation === 'Save' && file && !overwrite)
      throw Object.assign(new Error('File exists'), { code: 'EEXIST' })
    const action = operation === 'Save' && file ? 'Replace' : operation
    const validate = async () => {
      signal.throwIfAborted()
      if (
        (await realpath(folder)) !== folder ||
        (await identity(folder, true)) !== root ||
        (await identity(path)) !== file
      )
        denied()
    }
    if (
      action === 'Replace' ||
      (this.shared.get(folder) !== root && !(action === 'Save' && folder === this.downloads))
    ) {
      if (this.prompting) denied()
      this.prompting = true
      try {
        signal.throwIfAborted()
        const choice = await this.confirm(action, path, signal)
        if (!choice) denied()
        await validate()
        if (choice === 'folder' && action !== 'Replace') this.shared.set(folder, root)
      } finally {
        this.prompting = false
      }
    }
    return {
      path,
      replace: action === 'Replace',
      validate,
      read: async () => {
        await validate()
        const handle = await open(
          path,
          constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
        )
        try {
          const info = await handle.stat({ bigint: true })
          if (`${info.dev}:${info.ino}:${info.ctimeNs}` !== file) denied()
          return await handle.readFile()
        } finally {
          await handle.close()
        }
      },
    }
  }
}

export function bridgeFileConnectors(bundle: string) {
  const files = new BridgeFiles(macConfirm(bundle))
  return {
    connectUpload: () => new LocalUploadStream(undefined, files),
    connectDownload: () => new LocalDownloadStream(undefined, files),
  }
}
