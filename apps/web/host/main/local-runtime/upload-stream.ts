import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, isAbsolute, join } from 'node:path'

import { collectEntries } from '../../fileTransfer/local-entries.ts'
import { uploadEntriesIndividually } from '../../fileTransfer/upload-entries.ts'

import type { FilePolicy } from './bridge-files.ts'
import type { SocketEvent, SocketLike } from './tunnel-client.ts'
import type { PostTransfer } from '../../fileTransfer/types.ts'

/** The uploader's create/finalize calls travel on this authenticated stream.
 * Signed URLs never leave the trusted uploader/backend pair. No local login
 * is borrowed: the backend owns the requesting conversation's transfer scope. */
export class LocalUploadStream implements SocketLike {
  readyState = 0
  private started = false
  private readonly abort = new AbortController()
  private readonly listeners = new Map<string, Set<(event: SocketEvent) => void>>()
  private reply?: (value: unknown) => void

  private readonly upload: typeof uploadEntriesIndividually

  private readonly bridge?: FilePolicy

  constructor(upload = uploadEntriesIndividually, bridge?: FilePolicy) {
    this.bridge = bridge
    this.upload = upload
    queueMicrotask(() => {
      if (this.readyState !== 0) return
      this.readyState = 1
      this.emit('open', {})
    })
  }

  addEventListener(type: string, listener: (event: SocketEvent) => void): void {
    const listeners = this.listeners.get(type) ?? new Set()

    listeners.add(listener)
    this.listeners.set(type, listeners)
  }

  send(raw: string): void {
    if (this.readyState !== 1 || raw.length > 16384) return
    try {
      const message = JSON.parse(raw)

      if (this.reply) {
        const reply = this.reply

        this.reply = undefined
        reply(message)
      } else if (!this.started && typeof message.path === 'string') {
        this.started = true
        void this.run(message.path)
      }
    } catch {
      this.fail('invalid_request')
    }
  }

  private readonly post: PostTransfer = <T>(
    _team: string,
    _session: string | undefined,
    suffix: string,
    body?: unknown,
  ): Promise<T> =>
    new Promise((resolve, reject) => {
      if (this.readyState !== 1) return reject(new Error('Upload closed'))
      this.reply = (value) => {
        const response = value as { result?: unknown; error?: string }

        if (response.error) reject(new Error('Transfer rejected'))
        else resolve(response.result as T)
      }
      this.emit('message', { data: JSON.stringify({ t: 'post', suffix, body }) })
    })

  private async run(input: string): Promise<void> {
    try {
      let path = input.startsWith('~/') ? join(homedir(), input.slice(2)) : input

      if (!isAbsolute(path)) return this.fail('absolute_path_required')
      const grant = await this.bridge?.authorize(path, 'Upload', false, this.abort.signal)
      if (grant) path = grant.path
      const info =
        grant?.size !== undefined ? { size: grant.size, isFile: () => true } : await stat(path)

      if (!info.isFile()) return this.fail('not_a_file')
      await this.upload(
        '',
        undefined,
        grant
          ? [
              {
                path,
                fileName: basename(path),
                relPath: basename(path),
                size: info.size,
                contentType: null,
              },
            ]
          : await collectEntries([path]),
        this.post,
        undefined,
        this.abort.signal,
        grant?.read,
      )
      if (this.readyState !== 1) return
      this.emit('message', { data: JSON.stringify({ t: 'done' }) })
      this.close()
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code

      if (code === 'transfer_denied') return this.fail(code)
      this.fail(
        code === 'ENOENT'
          ? 'file_not_found'
          : code === 'EACCES'
            ? 'file_unreadable'
            : 'upload_failed',
      )
    }
  }

  private fail(error: string): void {
    if (this.readyState !== 1) return
    this.emit('message', { data: JSON.stringify({ t: 'error', error }) })
    this.close()
  }

  close(): void {
    if (this.readyState === 3) return
    this.readyState = 3
    this.abort.abort()
    this.reply?.({ error: 'closed' })
    this.reply = undefined
    this.emit('close', { code: 1000 })
    this.listeners.clear()
  }

  private emit(type: string, event: SocketEvent): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }
}
