import { tool } from 'ai'
import { z } from 'zod'

import { requestSkillImport } from '@/lib/agent/skill-store/task-import'
import { label, run } from '@/lib/agent/tools-team-skill-list'

import { previewRunStreamId } from '../run-frame-bridge'

import { proactiveSilent } from './proactive-gate'

import type { PreviewToolContext } from '../preview-tool-context'

export function skillImportTool(ctx: PreviewToolContext) {
  return tool({
    description:
      'Review a user-supplied skill ZIP attached to this task or a public GitHub repository and request installation approval. The server installs only after the owner approves the card. Never execute package code or use skill_create or skill_upsert for imports.',
    inputSchema: z.object({
      label,
      source: z
        .string()
        .trim()
        .min(1)
        .max(500)
        .describe(
          'Exact attached ZIP filename without directories, or public GitHub URL including the skill folder if known.',
        ),
      name: z
        .string()
        .trim()
        .min(1)
        .max(80)
        .optional()
        .describe('Exact skill name when the source contains multiple skills.'),
    }),
    execute: async (input) =>
      run(async () => {
        if (
          ctx.sharedChannel ||
          (ctx.conversationOwnerUserId && ctx.conversationOwnerUserId !== ctx.userId) ||
          (await proactiveSilent(ctx, previewRunStreamId))
        )
          return {
            ok: false,
            error: 'Only the task owner can request a skill import in an ordinary turn.',
          }

        return requestSkillImport(ctx, input, await previewRunStreamId(ctx))
      }),
  })
}
