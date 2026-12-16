import { z } from 'zod'
import {
  relativeProjectPath,
  expectedWorkspaceInput,
  expectedWorkspaceQueryInput,
} from './contracts'

const readLimit = 512 * 1024

export const writeLimit = 48 * 1024
const teamId = z.string().optional()

export const revision = z.string().regex(/^[a-f0-9]{64}$/)

export const browseWorkspaceInput = z
  .object({
    path: relativeProjectPath.or(z.literal('')).default(''),
    teamId,
    expectedWorkspace: expectedWorkspaceQueryInput,
  })
  .strict()
export const readWorkspaceFileInput = z
  .object({
    path: relativeProjectPath,
    teamId,
    preview: z.literal('1').optional(),
    expectedWorkspace: expectedWorkspaceQueryInput,
  })
  .strict()
export const indexWorkspaceInput = z
  .object({ teamId, expectedWorkspace: expectedWorkspaceQueryInput })
  .strict()
export const searchWorkspaceInput = z
  .object({
    query: z.string().trim().min(1).max(200),
    content: z.literal('1').optional(),
    teamId,
    expectedWorkspace: expectedWorkspaceQueryInput,
  })
  .strict()
export const writeWorkspaceFileInput = z
  .object({
    operationId: z.string().uuid(),
    path: relativeProjectPath,
    expectedRevision: revision.nullable(),
    expectedWorkspace: expectedWorkspaceInput.optional(),
    text: z
      .string()
      .max(writeLimit)
      .refine(
        (text) => !text.includes('\0') && Buffer.byteLength(text, 'utf8') <= writeLimit,
        'Text editing is limited to 48 KiB.',
      ),
  })
  .strict()
const transferId = z.string().regex(/^[a-f0-9]{24}$/i)
const sourceAttachment = {
  messageId: z.string().min(1).max(320),
  groupId: transferId,
}

export const workspaceAttachmentInput = z.object({ ...sourceAttachment, teamId }).strict()
export const importWorkspaceAttachmentInput = z
  .object({
    ...sourceAttachment,
    fileId: transferId,
    operationId: z.string().uuid(),
    path: relativeProjectPath,
    expectedWorkspace: expectedWorkspaceInput,
  })
  .strict()
export const listing = z.object({
  entries: z.array(z.object({ name: z.string(), kind: z.enum(['file', 'directory']) })).max(500),
  truncated: z.boolean(),
})
export const pathIndex = z.object({
  paths: z.array(relativeProjectPath).max(20_000),
  truncated: z.boolean(),
})
export const results = z.object({
  entries: z
    .array(
      z.object({
        path: relativeProjectPath,
        kind: z.enum(['file', 'directory']),
        line: z.number().int().positive().optional(),
        column: z.number().int().positive().optional(),
        snippet: z.string().max(240).optional(),
      }),
    )
    .max(100),
  truncated: z.boolean(),
})
export const fileResult = z.object({
  size: z.number().int().min(0).max(readLimit),
  revision,
  binary: z.boolean(),
  data: z.string().optional(),
})
export const written = z.object({ size: z.number().int().min(0).max(writeLimit), revision })
