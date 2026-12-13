import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { z } from 'zod'

const destination = z
  .object({ kind: z.enum(['web', 'desktop']), origin: z.string().max(300) })
  .strict()

export type WorkspaceOAuthReturn = z.infer<typeof destination>

export function workspaceReturn(value: unknown) {
  if (value === undefined) return undefined

  const parsed = destination.safeParse(value)
  const origin = parsed.success && URL.parse(parsed.data.origin)

  if (parsed.success && origin && origin.origin === parsed.data.origin) {
    const loopback =
      origin.protocol === 'http:' && origin.hostname === '127.0.0.1' && Number(origin.port) >= 1024

    if (parsed.data.kind === 'desktop' && loopback) return parsed.data
    if (parsed.data.kind === 'web') {
      const configured = config.auth.workspaceOrigin ?? config.auth.publicBaseUrl
      const localWeb =
        loopback ||
        (origin.protocol === 'http:' &&
          origin.hostname === 'localhost' &&
          origin.origin === config.auth.publicBaseUrl)

      if (
        (origin.protocol === 'https:' && configured === origin.origin) ||
        (localWeb && config.localStack)
      ) {
        return parsed.data
      }
    }
  }
  throw new AppError(400, 'invalid_request', 'The OAuth return destination is invalid')
}
